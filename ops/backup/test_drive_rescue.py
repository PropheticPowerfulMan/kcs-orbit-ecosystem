import datetime as dt
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import drive_rescue as job


class DriveRecoveryTests(unittest.TestCase):
    def test_midnight_in_kinshasa(self):
        case = {'verifiedFiles': True, 'completed': '2026-12-17T23:12:22+00:00'}
        self.assertTrue(job.recent(case, dt.date(2026, 12, 18)))
        self.assertFalse(job.recent(case, dt.date(2026, 12, 19)))
        self.assertFalse(job.recent({'verifiedFiles': False}, dt.date.today()))

    def test_capacity_and_reserves(self):
        job.check_capacity(19 * job.GIB, job.GIB, 11 * job.GIB)
        for used, size, free in [(20, 1, 78), (0, 2, 11), (0, 4, 78), (0, 0, 78)]:
            with self.assertRaises(RuntimeError):
                job.check_capacity(used * job.GIB, size * job.GIB, free * job.GIB)

    def test_modified_download_is_rejected_before_extraction(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            data = folder / 'test.tar'
            data.write_bytes(b'incomplete')
            with self.assertRaisesRegex(RuntimeError, 'SHA-256'):
                job.restore_readback(folder, data, '0' * 64, 'x', {})
            self.assertFalse((folder / 'isolated').exists())

    def test_plain_files_and_links_are_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            repo = folder / 'KCS-Restic'
            repo.mkdir()
            leak = repo / 'credentials'
            leak.write_text('dummy')
            with self.assertRaises(RuntimeError):
                job.pack(repo, folder / 'a.tar')
            leak.rename(folder / 'outside')
            (repo / 'config').symlink_to(folder / 'outside')
            with self.assertRaises(RuntimeError):
                job.pack(repo, folder / 'b.tar')

    def test_drive_failure_is_not_success(self):
        with patch.object(job.subprocess, 'run') as run:
            run.return_value.returncode = 1
            with self.assertRaisesRegex(RuntimeError, 'Drive copyto'):
                job.remote('copyto', 'dummy', 'dummy')


if __name__ == '__main__':
    unittest.main()
