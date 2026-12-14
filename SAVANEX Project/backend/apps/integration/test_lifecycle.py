from datetime import date
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIRequestFactory
from apps.users.models import User
from apps.students.models import Student
from apps.teachers.models import Teacher
from apps.classes.models import AcademicYear, Level, Class
from .lifecycle import registry_lifecycle_view
@override_settings(KCS_NEXUS_AUTH_KEY='qa-lifecycle-key')
class RegistryLifecycleTests(TestCase):
    def setUp(self):
        self.factory=APIRequestFactory()
        self.user=User.objects.create(username='QA-P1',kcs_card_id='QA-P1',email='qa-parent@example.invalid',role='parent',password='SYNTHETIC-PRESERVED-HASH',access_code='QA-ACCESS')
        self.identity={'id':'qa-parent','externalIds':[{'appSlug':'SAVANEX','externalId':'QA-P1'}]}
    def call(self,action,**payload):
        req=self.factory.post('/api/integration/registry-lifecycle/',{'action':action,**payload},format='json',HTTP_X_API_KEY='qa-lifecycle-key')
        return registry_lifecycle_view(req)
    def capture(self,identity=None,kind='parent'):
        response=self.call('capture',entityType=kind,identity=identity or self.identity)
        self.assertEqual(response.status_code,200)
        return response.data['signedContext']
    def test_key_and_signed_context_are_required(self):
        request=self.factory.post('/',{'action':'capture','entityType':'parent','identity':self.identity},format='json')
        self.assertEqual(registry_lifecycle_view(request).status_code,401)
        self.assertEqual(self.call('restore',signedContext='invalid').status_code,400)
    def test_capture_is_read_only_and_retry_restoration_preserves_credentials(self):
        before=(self.user.password,self.user.access_code,self.user.role,self.user.updated_at)
        token=self.capture();self.user.refresh_from_db();self.assertEqual(self.user.updated_at,before[3]);self.assertTrue(self.user.is_active)
        for _ in range(2):self.assertEqual(self.call('archive',signedContext=token).status_code,200)
        self.user.refresh_from_db();self.assertFalse(self.user.is_active)
        self.assertEqual(self.call('preflight',signedContext=token).status_code,200)
        for _ in range(2):self.assertEqual(self.call('restore',signedContext=token).status_code,200)
        self.user.refresh_from_db();self.assertTrue(self.user.is_active);self.assertEqual((self.user.password,self.user.access_code,self.user.role),before[:3])
    def test_an_existing_inactive_account_stays_inactive(self):
        self.user.is_active=False;self.user.save(update_fields=['is_active','updated_at'])
        token=self.capture();self.call('archive',signedContext=token);self.assertEqual(self.call('restore',signedContext=token).status_code,200)
        self.user.refresh_from_db();self.assertFalse(self.user.is_active)
    def test_a_manual_change_after_archival_is_not_overwritten(self):
        token=self.capture();self.call('archive',signedContext=token)
        User.objects.filter(pk=self.user.pk).update(phone='QA-MANUAL-CHANGE',updated_at=timezone.now())
        self.assertEqual(self.call('restore',signedContext=token).status_code,409)
        self.user.refresh_from_db();self.assertFalse(self.user.is_active);self.assertEqual(self.user.phone,'QA-MANUAL-CHANGE')
    def test_an_old_snapshot_cannot_restore_a_later_archive(self):
        first=self.capture();self.call('archive',signedContext=first);self.call('restore',signedContext=first)
        second=self.capture();self.call('archive',signedContext=second)
        self.assertEqual(self.call('restore',signedContext=first).status_code,409)
        self.assertEqual(self.call('restore',signedContext=second).status_code,200)
    def test_source_roles_and_superusers_are_protected(self):
        token=self.capture();self.call('archive',signedContext=token);User.objects.filter(pk=self.user.pk).update(role='teacher')
        self.assertEqual(self.call('restore',signedContext=token).status_code,409)
        User.objects.filter(pk=self.user.pk).update(role='parent',is_superuser=True)
        self.assertEqual(self.call('capture',entityType='parent',identity=self.identity).status_code,403)
    def test_teacher_profile_and_employment_status_are_restored_without_deletion(self):
        user=User.objects.create(username='QA-T1',email='qa-teacher@example.invalid',role='teacher',password='SYNTHETIC')
        teacher=Teacher.objects.create(user=user,teacher_id='QA-T1',hire_date=date(2020,1,1))
        before=teacher.employment_status
        token=self.capture({'id':'qa-teacher','employeeId':'QA-T1'},'teacher')
        self.assertEqual(self.call('archive',signedContext=token).status_code,200);teacher.refresh_from_db();self.assertFalse(teacher.is_active)
        self.assertEqual(self.call('restore',signedContext=token).status_code,200);teacher.refresh_from_db();self.assertTrue(teacher.is_active);self.assertEqual(teacher.employment_status,before)
    def test_student_profiles_without_a_timestamp_are_supported_and_class_is_preserved(self):
        year=AcademicYear.objects.create(name='2026-2027',start_date=date(2026,9,1),end_date=date(2027,6,30),is_current=True)
        level=Level.objects.create(name='QA');school_class=Class.objects.create(name='Grade 12',level=level,academic_year=year)
        user=User.objects.create(username='QA-S1',email='qa-student@example.invalid',role='student',password='SYNTHETIC')
        student=Student.objects.create(user=user,student_id='QA-S1',gender='F',date_of_birth=date(2010,1,1),current_class=school_class)
        token=self.capture({'id':'qa-student','studentNumber':'QA-S1'},'student')
        self.assertEqual(self.call('archive',signedContext=token).status_code,200)
        self.assertEqual(self.call('restore',signedContext=token).status_code,200)
        student.refresh_from_db();self.assertTrue(student.is_active);self.assertEqual(student.current_class_id,school_class.pk)
