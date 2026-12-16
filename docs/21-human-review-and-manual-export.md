# CINEFLOW human review and manual export

CINEFLOW owns research, scripting, creative planning, asset selection, editing, rendering and quality assurance. It does not upload or publish videos to YouTube or any social platform.

## Production lifecycle

1. The production pipeline creates a video and runs the comprehensive Video QA orchestrator against the actual rendered MP4.
2. CINEFLOW stores the draft video and its QA report, including when QA fails.
3. A human downloads and reviews the draft. A QA-passing draft enters AWAITING_APPROVAL. A failed draft enters REVISION_REQUIRED but remains available for inspection.
4. The human approves a passing video. Only then does the production become VIDEO_READY.
5. If changes are needed, the human updates the saved Studio timeline and requests a revision. Specific scene IDs may be supplied when stock footage must be replaced.
6. CINEFLOW reuses the persistent production workspace, existing research, script, narration and approved assets. It rebuilds the timeline/edit/render plans, renders again and runs QA again. It does not restart paid generation stages.

## Revision cost controls

- Research, scripting, narration and AI image/video generation are skipped during targeted revisions.
- Supplying scene IDs replaces only those stock footage selections through the existing stock provider flow.
- Without scene IDs, the latest saved Studio timeline draft is used to rebuild and render.
- Revisions are bounded by CINEFLOW_MAX_REVISIONS, default 3.
- If the saved workspace is missing, CINEFLOW stops with REVISION_CONTEXT_MISSING rather than silently restarting production.

## Human controls

- List pending approvals with the production approval tools.
- Download the latest video and QA report from the production artifacts.
- Approve only after reviewing the video.
- Save timeline changes in Studio before requesting a revision. A free-text reason is recorded for the audit trail. Timeline changes are applied from the saved Studio draft, while sceneIds trigger targeted stock-footage replacement.
- Request a revision with a clear reason and optional scene IDs.

## Delivery

The final MP4 and its quality report are available as downloadable artifacts. The user handles all uploads and publishing manually. There are no automatic publishing, scheduling or social upload workers in the CINEFLOW workflow.
