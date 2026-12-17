export const cellTextMarks=[['Bold',1,'b'],['Italic',2,'i'],['Underline',4,'u']];
export const cellTextFields=['code','application','object','cmf','illuminance'];

export function cellTextRuns(text,ranges=[]){
 const runs=[];
 let position=0;
 for(const [start,end,marks] of ranges){
  if(start>position)runs.push({text:text.slice(position,start),marks:0});
  runs.push({text:text.slice(start,end),marks});
  position=end;
 }
 if(position<text.length)runs.push({text:text.slice(position),marks:0});
 return runs;
}

export function appendTextRange(ranges,start,end,marks){
 if(!marks||start===end)return;
 const previous=ranges.at(-1);
 if(previous?.[1]===start&&previous[2]===marks)previous[1]=end;
 else ranges.push([start,end,marks]);
}

export function selectedTextMarks(ranges,start,end){
 if(start===end)return 0;
 let active=7,position=start;
 for(const [left,right,marks] of ranges){
  if(right<=start)continue;
  if(left>position)return 0;
  active&=marks;
  position=right;
  if(position>=end)return active;
 }
 return 0;
}

export function toggleTextMark(text,ranges,start,end,mark){
 if(start===end)return ranges;
 const remove=Boolean(selectedTextMarks(ranges,start,end)&mark);
 const result=[];
 let offset=0;
 for(const run of cellTextRuns(text,ranges)){
  const limit=offset+run.text.length;
  const left=Math.max(offset,start),right=Math.min(limit,end);
  if(left>=right)appendTextRange(result,offset,limit,run.marks);
  else{
   appendTextRange(result,offset,left,run.marks);
   appendTextRange(result,left,right,remove?run.marks&~mark:run.marks|mark);
   appendTextRange(result,right,limit,run.marks);
  }
  offset=limit;
 }
 return result;
}

export function trimFormattedCell(text,ranges){
 const trimmed=text.trim();
 const offset=text.length-text.trimStart().length;
 const result=[];
 for(const [start,end,marks] of ranges){
  const left=Math.max(0,start-offset),right=Math.min(trimmed.length,end-offset);
  if(left<right)appendTextRange(result,left,right,marks);
 }
 return {text:trimmed,ranges:result};
}
