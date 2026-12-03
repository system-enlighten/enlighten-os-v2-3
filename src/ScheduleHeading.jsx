import React from 'react';
import './TechnicalDocumentation.css';
import './ProjectProductDocuments.css';
export default function ScheduleHeading({project,title="Luminaire Schedule",showNotes=true}){
 return <header className="technical-document-heading luminaire-document-heading">
  <h1>{title}</h1>
  {project?.name&&<h2>{project.name}</h2>}
  {showNotes&&<p>Lights with a specific character are a part of the <strong>exhibit designers’ BOQ</strong> &amp; not this Luminaire Schedule.<br/>For detailed description, refer luminaire specification sheets.</p>}
 </header>;
}
