-- Expand the Studio document types to match the REST/MCP application contract.
ALTER TABLE saas.studio_documents
  DROP CONSTRAINT IF EXISTS studio_documents_document_type_check;

ALTER TABLE saas.studio_documents
  ADD CONSTRAINT studio_documents_document_type_check
  CHECK (document_type IN (
    'research', 'script', 'creative_brief', 'creative_blueprint',
    'scene_plan', 'storyboard', 'shot_list', 'timeline', 'edit_plan'
  ));

CREATE UNIQUE INDEX IF NOT EXISTS studio_documents_version_unique
  ON saas.studio_documents (organization_id, project_id, document_type, version);
