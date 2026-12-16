"""Synthetic tests. No production Docker, databases or Drive configuration."""
import hashlib
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import continuity as c
import guards


class RecoveryTests(unittest.TestCase):
    def test_refuse_bad_target_and_invalid_snapshot(self):
        with self.assertRaises(RuntimeError):
            c.validate_id('latest')
        with self.assertRaises(RuntimeError):
            c.extract('a' * 64, Path('/etc'))
        with self.assertRaises(RuntimeError):
            c.extract('a' * 64, Path('relative'))

    def test_planner_rows_and_corruption(self):
        with tempfile.TemporaryDirectory() as t:
            root = Path(t)
            sample = root / 'eduplanner-profiles.ndjson'
            sample.write_bytes(b'{"id":"abc"}\n')
            meta = {'eduplanner': {'profiles': {'sha256': hashlib.sha256(sample.read_bytes()).hexdigest(),
                                                'records': 1}}}
            c.verify_planner(root, meta)
            sample.write_bytes(b'{"id":"other"}\n')
            with self.assertRaisesRegex(RuntimeError, 'hash'):
                c.verify_planner(root, meta)

    def test_missing_configuration_and_volume_fail_closed(self):
        meta = {'databases': {}, 'configuration': [], 'volumes': []}
        with patch.object(c, 'restic', return_value=json.dumps(meta)):
            with self.assertRaisesRegex(RuntimeError, 'inventory'):
                c.inventory('1' * 64)
            meta.update(configuration=c.ACTIVE, volumes=c.VOLUMES)
        with patch.object(c, 'restic', return_value=json.dumps(meta)):
            with self.assertRaisesRegex(RuntimeError, 'database set'):
                c.inventory('1' * 64)

    def test_auxiliary_database_is_not_a_primary(self):
        with patch.object(c, 'source_db', return_value='edupay'):
            with self.assertRaisesRegex(RuntimeError, 'Missing primary'):
                c.db_names('edupay')

    def test_primary_inventory_and_restore_counts(self):
        rows = {n + '--' + db + '.dump': {'service': n, 'database': db, 'tables': 5}
                for n, db in c.PRIMARY_DB.items()}
        meta = {'databases': rows, 'configuration': c.ACTIVE, 'volumes': c.VOLUMES}
        def check():
            with patch.object(c, 'restic', return_value=json.dumps(meta)):
                return c.inventory('a' * 64)
        check()  # original unversioned point
        meta['version'] = 2
        check()
        row = rows['edupay--edupay_clean.dump']
        with self.assertRaisesRegex(RuntimeError, 'mismatch'):
            c.check_tables(row, 4)
        row['tables'] = 0
        with self.assertRaisesRegex(RuntimeError, 'Empty primary'):
            check()
        rows['edupay--edupay.dump'] = rows.pop('edupay--edupay_clean.dump')
        row['database'] = 'edupay'
        with self.assertRaisesRegex(RuntimeError, 'Missing primary'):
            check()

    def test_disabled_or_stopped_timer_is_reported(self):
        ok = 'ActiveState=active\nUnitFileState=enabled'
        for bad in (ok.replace('enabled', 'disabled'), ok.replace('=active', '=inactive')):
            states = [bad] + [ok] * (len(guards.TIMERS) - 1) + ['Result=success']
            with patch.object(guards, 'run', side_effect=states):
                self.assertEqual(guards.timer_alerts(), ['TIMER_INACTIVE backup'])

    def test_failed_web_route_check_is_reported(self):
        ok = 'ActiveState=active\nUnitFileState=enabled'
        states = [ok] * len(guards.TIMERS) + ['Result=exit-code']
        with patch.object(guards, 'run', side_effect=states):
            self.assertEqual(guards.timer_alerts(), ['WEB_ROUTE_CHECK_FAILED'])

    def test_runtime_change_is_detected(self):
        rows = {'demo': {'ready': True, 'privileged': False, 'readonly': True}}
        with tempfile.TemporaryDirectory() as td:
            folder = Path(td)
            (folder / 'continuity').mkdir(mode=0o700)
            (folder / 'backups').mkdir(mode=0o700)
            key = folder / 'demo.key'
            key.write_text('synthetic')
            key.chmod(0o600)
            with patch.multiple(guards, TRACK=[], STATE=folder, BASE=folder, CONFIG=folder,
                                KEY=key, CONF=[], DRIVE=folder/'absent'), patch.object(guards, 'secure', return_value=True):
                reference = guards.baseline(rows)
                rows['demo']['readonly'] = False
                self.assertIn('DRIFT demo', guards.inspect(rows, reference))

    @unittest.skipUnless(os.geteuid() == 0, 'Uses temporary root-owned test files')
    def test_encrypted_copy_preserves_original_and_wrong_key_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {}):
            root = Path(tmp)
            src, dst = root / 'src', root / 'dst'
            key, test = root / 'key', root / 'item'
            key.write_text('synthetic only')
            key.chmod(0o600)
            test.write_text('restored value')
            with patch.multiple(c, REPO=src, KEY=key, CLOUD=str(dst), DRIVE=root/'unused'), \
                 patch.object(c, 'remote_ready', return_value=True):
                c.restic('init','--repository-version','2')
                c.restic('backup', '--host', c.HOST, '--tag', c.TAG, test)
                sid = c.snapshots()[0]['id']
                c.restic('init','--repository-version','2','--from-repo',src,
                         '--from-password-file',key,'--copy-chunker-params',cloud=True)
                c.restic('copy','--from-repo',src,'--from-password-file',key,sid,cloud=True)
                remote = c.snapshots(True)[0]
                self.assertEqual(remote.get('original', remote['id']), sid)
                self.assertEqual(c.restic('dump',remote['id'],test,cloud=True),'restored value')
                key.write_text('wrong key')
                with self.assertRaises(RuntimeError):
                    c.restic('snapshots',cloud=True)


if __name__ == '__main__':
    unittest.main()
