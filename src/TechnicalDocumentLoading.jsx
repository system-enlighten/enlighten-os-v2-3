import React from 'react';
import {Loader2} from 'lucide-react';
import './TechnicalDocumentation.css';

export default function TechnicalDocumentLoading({children,compact=false}){
 return <div className={'technical-document-loading'+(compact?' is-saving':'')} role="status">
  <Loader2 size={22} aria-hidden="true"/>
  <span>{children}</span>
 </div>;
}
