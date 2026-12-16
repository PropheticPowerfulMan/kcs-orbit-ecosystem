"""Run with python3 -B ops/production/test_web_route_guard.py."""
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch, call
import web_route_guard as guard


class RouteGuard(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.enterContext(patch.object(guard, 'STATE', Path(folder.name)))
        self.enterContext(patch.object(guard.time, 'sleep'))

    def series(self, statuses, repairable=True):
        with (patch.object(guard, 'probe', side_effect=statuses),
              patch.object(guard.time, 'time', side_effect=range(10000, 12000, 60)),
              patch.object(guard, 'repairable', return_value=repairable),
              patch.object(guard, 'succeeds', return_value=False) as run):
            for _ in statuses:
                guard.monitor('nexus')
            return run.call_args_list

    def test_only_one_graceful_reload_on_persistent_gateway_error(self):
        self.assertEqual(self.series(['502', '504', '502', '502', 'ok', '502', '502']), [
            call('docker', 'exec', 'kcs-orbit-production-nexus_web-1', 'nginx', '-s', 'reload')
        ])

    def test_transient_and_non_proxy_failures_never_reload(self):
        self.assertEqual(self.series(['502', 'ok', '401', '403', '429', '503', 'transport']), [])

    def test_no_reload_if_api_or_config_fails(self):
        for results in ([False], [True, True], [True, False, False]):
            with patch.object(guard, 'succeeds', side_effect=results):
                self.assertFalse(guard.repairable('nexus'))
        self.assertEqual(self.series(['502', '502'], False), [])

    def test_direct_savanex_probe_uses_the_api_host_only(self):
        with patch.object(guard, 'succeeds', side_effect=[True, False, True]) as run:
            self.assertTrue(guard.repairable('savanex'))
            direct, local, validation = run.call_args_list
            self.assertIn('--header=Host: api-savanex.' + guard.DOMAIN, direct.args)
            self.assertEqual(direct.args[-1], guard.ROUTES['savanex'][2])
            self.assertEqual(local.args[-1], 'http://127.0.0.1/_kcs_api_ready')
            self.assertEqual(validation.args[-2:], ('nginx', '-t'))

    def test_anonymous_response_is_checked(self):
        for name, response, valid in [
            ('nexus', '401 application/json; charset=utf-8', True),
            ('nexus', '200 text/html', False), ('nexus', '401 text/html', False),
            ('savanex', '200 application/json', True), ('savanex', '200 text/html', False)
        ]:
            with patch.object(subprocess, 'run', return_value=subprocess.CompletedProcess([], 0, response)):
                self.assertEqual(guard.probe(name) == 'ok', valid)

    def test_failed_deployment_gate_never_reloads(self):
        with patch.object(guard, 'probe', return_value='502'), patch.object(guard, 'succeeds') as run:
            self.assertFalse(guard.verify('savanex'))
            run.assert_not_called()


if __name__ == '__main__':
    unittest.main()
