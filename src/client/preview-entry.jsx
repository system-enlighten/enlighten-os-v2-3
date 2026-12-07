import React from 'react';
import ClientPortal from './ClientPortal.jsx';
import {sampleTechnicalSheets} from './ClientStudioSheets.jsx';
import {previewWorkspace} from './project.mjs';

export default function ClientPreview() {
  const mode = document.querySelector('meta[name="enlighten-preview-mode"]')?.content;
  const {project,access} = previewWorkspace(window.location.search || (mode ? `?preview=${mode}` : ''));
  return <ClientPortal project={{...project,technicalSheets:sampleTechnicalSheets(project)}} access={access} defaultPage={mode === 'completed' ? 'maintenance' : 'dashboard'}/>;
}
