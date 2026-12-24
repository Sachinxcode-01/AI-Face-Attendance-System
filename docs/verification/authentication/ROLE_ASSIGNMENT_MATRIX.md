# Role Assignment & Provisioning Matrix

| Role | Scope | Authorised Provisioning Paths | Forbidden Self-Service Paths | Default MFA Policy |
|---|---|---|---|---|
| `student` | Institution (`<cid>::student`) | Admin provisioning, bulk academic enrolment import, or institutional invitation (`POST /api/v1/auth/invitations/accept` or `/auth/register` with `invitation_code`) | Arbitrary self-assignment of department/programme/semester without institutional approval | Optional / institution-configured |
| `staff` | Institution (`<cid>::staff`) | Admin provisioning or institutional invitation | Self-promotion to elevated institutional roles | Optional / institution-configured |
| `teacher` | Institution (`<cid>::teacher`) | Authorised administrative provisioning (`POST /api/v1/admin/users/:id/assign-role`) or single-use signed faculty invitation (`Invitation`) | Automatic promotion via email domain or OAuth profile | Institution-configured |
| `parent` | Institution (`<cid>::parent`) | Guardian invitation or verified guardian linking (`POST /parent/link-student` with student confirmation or admin approval in `GuardianRelationship`) | Knowing a student ID/email alone without consent or admin verification | Optional / institution-configured |
| `admin` / `hod` / `principal` / `management` | Institution (`<cid>::<role>`) | Super Admin or authorised institutional admin (only `super_admin` can create/invite `admin`) | Public registration (`POST /auth/register` rejects `admin` with `401`/`403`) or OAuth signup | **Mandatory** for multi-workspace selection & workspace switching; strongly prompted in Portal shell |
| `super_admin` | Platform (`platform::super_admin`) or selected institution | Restricted platform-level provisioning only | Public registration (`403`), self-upgrade, email domain inference | **Mandatory** on multi-workspace selection & workspace/institution switching |
