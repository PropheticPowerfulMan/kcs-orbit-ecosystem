# Distance learning, full website photos and Syllabus reader

## Distance learning

The school-owned LiveKit service already exists. Production was on standby, with
no lessons created. Deployment deliberately does not activate remote mode for the
school. The SuperAdmin or Principal activates it explicitly with a reason and a
confirmation in Distance learning. Teachers can then choose **Start a
videoconference**, select a My courses subject and duration, and use **Start and
open my room**. The existing schedule workflow remains available. Starting a
scheduled class now also enters the organizer into the room. Enrolled learners
use **Join videoconference**; parents observe their linked child's verified
connection from their own account and cannot join as the learner.

The UI refreshes classes every 15 seconds and reports a cached, real video-server
control check instead of treating configured environment variables as readiness.
Microphone/camera remain off on entry, browser audio playback can be explicitly
enabled, and failed connections can request a fresh entry token. Leaving one's
room does not end the class. **End for everyone** requires an above-room
confirmation, closes the room, and preserves signed connection history. Limits
remain two live rooms and 32 participants per room. No recording or change to
official campus attendance is introduced.

`tests/classroom-proof.cjs` is a guarded private-origin browser integration test:
it checks explicit leadership activation, scoped teacher/student rights, the
one-action start, enrolled learner entry, decoded two-browser SFU video frames,
remote audio tracks, reliable chat, parent read-only/live status, closure/rejoin
denial and signed webhook history. It uses synthetic fixtures from
`jury_db/learning_stage_20261127`, a separate SFU/key pair and disabled SMTP/SMS.
All HTTP(S) requests outside `https://distance-qa.test` are blocked. Never point
the harness at production or remove its boundary checks.

## Full photographs

The home hero alone uses contain fitting, preserving its existing CMS DOM paths,
published image URL and complete source image. Desktop shows text and photo side
by side. Phones and tablets display the photo as a background behind Welcome,
with a readability veil and all text above it. Its frame follows the image's natural
aspect ratio. Other website photographs retain their original cover framing.
No source bytes are resized or compressed. See
`tests/visual-polish/README.md` for the responsive and light-theme follow-up.

## Syllabus PDF

The dialog uses 98vw (maximum 1920px) by 97dvh. The PDF remains authenticated and
is passed as bytes, preserving production CSP and per-version access. The reader
module loads concurrently with the file and warms on pointer/focus intent.
No persistent PDF cache or permission bypass is introduced.

`tests/photos-pdf.cjs` verifies all public photo pages at 1440/768/390px in FR/EN,
source aspect ratio, hero contain fitting, other-photo cover framing, no horizontal overflow, and current-private
PDF rendering, viewport size and parallel module/file loading. It requires the
same private staging boundary and synthetic fixtures. The public poster and a
synthetic PDF are runtime fixtures, never user credentials.

## Release

Only Nexus API and Nexus Web belong to this release. The KCS Classroom service,
proxy, databases, other apps and existing publication data stay on their current
versions. No migration is needed. Backup, image rollback retention, public
version/CSP checks and exact container-id comparison protect the targeted rollout.
