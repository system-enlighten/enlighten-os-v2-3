export function isRecommendationHeader(header){
 return /^(STRONGRECOMMENDATION|RECOMMENDEDPRODUCT(?:CODE)?)$/.test(String(header).toUpperCase().replace(/[^A-Z]/g,''));
}

export function recommendationValue(data,index){
 const col=(data.headers||[]).findIndex(isRecommendationHeader);
 const value=String(data.rows?.[index]?.[col]||'').trim();
 return value==='<>'?'':value;
}

export function recommendationDecisionKey(id,code){
 let hash=2166136261;
 for(const character of JSON.stringify([id,code]))hash=Math.imul(hash^character.charCodeAt(0),16777619);
 return 'RECOMMENDATION-'+(hash>>>0).toString(36)+id.slice(id.lastIndexOf('|'));
}

export function savedRecommendationDecision(assessment,id,code){
 if(!code)return undefined;
 const groups=assessment?.groups||{};
 const exact=groups[recommendationDecisionKey(id,code)];
 const group=exact?.recommendation?exact:groups[id];
 return group?.recommendation?.code===code?group:undefined;
}

export function recommendationDecision(assessment,id,code){
 return savedRecommendationDecision(assessment,id,code)?.recommendation.status||'';
}

export function approvedRecommendationSelection(assessment,id,code){
 const saved=savedRecommendationDecision(assessment,id,code);
 return saved?.recommendation.status==='approved'?saved.options?.find(option=>option.id===saved.selectedId):undefined;
}

export function vendorQuoteEligible(data,assessment,index,groupId,assessmentId=groupId,variantId=assessmentId) {
 const code=recommendationValue(data,index);
 const decision=code?recommendationDecision(assessment,groupId,code):'';
 if(decision)return decision!=='approved';
 const groups=assessment?.groups;
 // Keep an explicit selection or clearance when Output changes how the fitting is grouped.
 const group=groups?.[assessmentId]??groups?.[assessmentId===groupId?variantId:groupId];
 return !group?.selectedId||!!group.recommendation||
  !group.options?.some(option=>option.id===group.selectedId);
}

export function recommendationCodes(data,group){
 return [...new Set(group.sourceIndices.map(index=>recommendationValue(data,index)).filter(Boolean))];
}

export function recommendationApproved(assessment,id){
 return assessment?.groups?.[id]?.recommendation?.status==='approved'&&!!assessment.groups[id].selectedId;
}

export function recommendationGroupApproved(data,assessment,group){
 return group.sourceIndices.length>0&&group.sourceIndices.every(index=>{
  const code=recommendationValue(data,index);
  return code&&recommendationDecision(assessment,group.id,code)==='approved';
 });
}

export function ensureRecommendationColumn(data){
 if(!data.headers?.length||data.headers.some(h=>/^(STRONGRECOMMENDATION|RECOMMENDEDPRODUCT(?:CODE)?)$/.test(String(h).toUpperCase().replace(/[^A-Z]/g,''))))return data;
 if(data.headers.length>=80)return data;
 return {...data,headers:[...data.headers,'STRONG_RECOMMENDATION'],rows:data.rows.map(row=>[...row,''])};
}
