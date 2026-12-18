import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch
import agent


class Monitoring(unittest.TestCase):
    @patch.object(agent,'run')
    def test_service_observations_do_not_invent_probes(self, mock_run):
        mock_run.side_effect=['web|running|healthy\nproxy|running|none','db|running|unhealthy']
        observed={row['name']:row['health'] for row in agent.services()}
        self.assertEqual(observed,{'web':'healthy','proxy':'','db':'unhealthy'})


class Safety(unittest.TestCase):
    def setUp(self):
        folder=tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.enterContext(patch.object(agent,'HOME',Path(folder.name)))
        self.service=agent.Control()
        self.service.info={'at':time.time()}
        self.key='a'*25
        self.mock_run=self.enterContext(patch.object(agent,'run'))
        self.pre=self.enterContext(patch.object(self.service,'preflight',return_value={
            'jobs':[{'completed':time.time()}],'drive':False,'alerts':[]}))
        self.live=self.enterContext(patch.object(agent,'services',return_value=[
            {'state':'running','health':'healthy'}]*31))
        self.cache=self.enterContext(patch.object(agent,'inspect_cache',return_value={self.key:(37,'date',1)}))
        self.enterContext(patch.object(agent,'cache_rows',return_value=[]))
        self.enterContext(patch.object(agent.shutil,'disk_usage',return_value=type('Space',(),{'free':12*agent.GIB})))

    def test_reject_unsafe_candidates(self):
        old='2025-01-01T00:00:00Z'
        entry=dict(Type='regular',ID=self.key,Size=400,Shared=False,InUse=False,CreatedAt=old,LastUsedAt=old)
        now=agent.stamp('2025-02-01T00:00:00Z')
        self.assertIn(self.key,agent.eligible([entry],now))
        for changed in [dict(Shared=True),dict(InUse=True),dict(Mutable=True),dict(Type='internal'),
                        dict(LastUsedAt=None),dict(ID='*'),dict(CreatedAt='2025-01-31T00:00:00Z'),
                        dict(LastUsedAt='2025-01-28T00:00:00Z')]:
            self.assertFalse(agent.eligible([{**entry,**changed}],now))
        for ids in [[],['a.*'],['x']]:
            self.assertRaises(ValueError,agent.filter_id,ids)

    def test_no_other_verbs(self):
        for op in ('restore','delete','clean','prune','backup --force','mirror','stop','reboot','clean:'+self.key):
            self.assertRaises(ValueError,self.service.handle,op)
        self.mock_run.assert_not_called()

    def test_preview_binds_exact_ids_and_one_use(self):
        preview=self.service.handle('preview')
        self.mock_run.assert_not_called()
        name='clean:'+preview['nonce']
        self.service.handle(name)
        command=self.mock_run.call_args.args
        self.assertEqual(command[:3],('docker','buildx','prune'))
        self.assertIn('id~=^('+self.key+')$',command)
        self.assertIn('until=336h',command)
        self.assertRaises(ValueError,self.service.handle,name)
        self.mock_run.assert_called_once()

    def test_cache_changed(self):
        preview=self.service.handle('preview')
        self.cache.return_value={}
        self.assertRaises(ValueError,self.service.handle,'clean:'+preview['nonce'])
        self.mock_run.assert_not_called()

    def test_stale_or_unhealthy(self):
        for fail in ('expired','missing','backup'):
            self.service.last_scan=0
            preview=self.service.handle('preview')
            if fail=='expired':
                self.service.preview=(preview['nonce'],0,self.cache.return_value)
            if fail=='missing':
                self.live.return_value=[]
            if fail=='backup':
                self.pre.return_value['jobs'][0]['completed']=1
            self.assertRaises(ValueError,self.service.handle,'clean:'+preview['nonce'])
        self.mock_run.assert_not_called()

    def test_fixed_job_and_cooldown(self):
        self.service.handle('backup')
        self.mock_run.assert_called_once_with('systemctl','start','--no-block','kcs-continuity-backup.service')
        self.assertRaises(ValueError,self.service.handle,'backup')



class PortableSafety(unittest.TestCase):
    def test_refuse_unusable_exports_before_start(self):
        import agent, base64, time
        from unittest.mock import patch
        from types import SimpleNamespace
        with patch.object(agent,'read',return_value={'state':'idle'}) as read, \
             patch.object(agent.shutil,'disk_usage') as usage, \
             patch.object(agent.threading,'Thread') as thread, \
             patch.object(agent,'persist') as persist:
            export=agent.Portable()
            for state,phrase,age,space in [
                ('running',b'x'*32,1,40), ('ready',b'x'*32,1,40),
                ('idle',b'x'*19,1,40), ('idle',b'x'*101,1,40),
                ('idle',b'x'*32,9*3600,40), ('idle',b'x'*32,5,9),
            ]:
                with self.subTest(state=state, length=len(phrase), age=age, space=space):
                    with patch.object(export,'status',return_value={'state':state}), \
                         patch.object(agent,'stamp',return_value=time.time()-age):
                        read.return_value={'completed':'mock'}
                        usage.return_value=SimpleNamespace(free=space*agent.GIB)
                        self.assertRaises(ValueError,export.start,base64.b64encode(phrase).decode())
            thread.assert_not_called()
            persist.assert_not_called()

    def test_busy_or_expired_metrics_prevent_an_operation(self):
        import agent, time
        from unittest.mock import patch
        with patch.object(agent,'read',side_effect=lambda path,default:default), \
             patch.object(agent,'backups') as backup,patch.object(agent,'run') as run:
            service=agent.Control()
            for age,state in [(181,'idle'),(-120,'idle'),(0,'running')]:
                with self.subTest(age=age,state=state):
                    service.info={'at':time.time()-age}
                    service.portable.state={'state':state}
                    self.assertRaises(ValueError,service.handle,'backup')
            backup.assert_not_called()
            run.assert_not_called()


if __name__=='__main__':
    unittest.main()
