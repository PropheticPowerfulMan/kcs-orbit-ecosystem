import unittest
from unittest.mock import patch
from datetime import datetime, timedelta
from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from app.models.user import User, Role
from app.models.password_reset import PasswordResetToken
from app.services.password_recovery import request_local_recovery, reset_local_password
from app.core.security import get_password_hash, verify_password

class LocalRecoveryTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine('sqlite:///:memory:')
        User.__table__.create(self.engine)
        PasswordResetToken.__table__.create(self.engine)
        self.db = Session(self.engine)
        self.user = User(full_name='Training user', email='user@recovery.invalid', role=Role.TEACHER, department='Training', hashed_password=get_password_hash('Original-7!Amber'))
        self.other = User(full_name='Other user', email='other@recovery.invalid', role=Role.TEACHER, department='Training', hashed_password=get_password_hash('Other-7!Amber'))
        self.db.add_all([self.user, self.other]); self.db.commit()
        self.original = self.user.hashed_password
        self.other_original = self.other.hashed_password
    def tearDown(self):
        self.db.close(); self.engine.dispose()
    def issue(self):
        with patch('app.services.password_recovery.send_local_recovery') as send:
            request_local_recovery(self.db, self.user.email)
            return send.call_args.args[1]
    def test_request_never_changes_password(self):
        self.issue(); self.db.refresh(self.user)
        self.assertEqual(self.user.hashed_password, self.original)
    @patch('app.core.ecosystem_access.ensure_ecosystem_access')
    def test_single_use_and_other_user_unchanged(self, _access):
        token = self.issue()
        reset_local_password(self.db, token, 'New-8!Violet-Stone')
        self.db.refresh(self.user); self.db.refresh(self.other)
        self.assertTrue(verify_password('New-8!Violet-Stone', self.user.hashed_password))
        self.assertEqual(self.other.hashed_password, self.other_original)
        with self.assertRaises(HTTPException): reset_local_password(self.db, token, 'Next-9!Violet-Stone')
    def test_expired_link_rejected(self):
        token = self.issue()
        self.db.query(PasswordResetToken).update({'expires_at': datetime.utcnow()-timedelta(minutes=1)}); self.db.commit()
        with self.assertRaises(HTTPException): reset_local_password(self.db, token, 'New-8!Violet-Stone')
        self.db.refresh(self.user); self.assertEqual(self.user.hashed_password, self.original)
    def test_new_request_invalidates_previous_link(self):
        first = self.issue(); self.issue()
        with self.assertRaises(HTTPException): reset_local_password(self.db, first, 'New-8!Violet-Stone')
    def test_unknown_account_sends_nothing(self):
        with patch('app.services.password_recovery.send_local_recovery') as send:
            request_local_recovery(self.db, 'nobody@recovery.invalid')
            send.assert_not_called()
