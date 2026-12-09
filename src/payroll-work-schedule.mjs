export const officeScheduleChange='2026-12-02';
export const systemLateWarningCutoff='10:05';

export function payrollWorkDay(date){
 const day=new Date(date+'T00:00:00Z').getUTCDay();
 const current=date>=officeScheduleChange;
 return {
  arrival:current?'09:00':'10:00',
  departure:current?'19:00':'18:00',
  highlightedDeparture:current?'19:00':'17:46',
  dayOff:day===0?'Sunday':date>='2026-12-01'&&day===6?'Saturday':'',
 };
}

export function normalizeMachinePunch(punch){
 // Time Card exports can put their only punch in In, even when it was recorded at departure.
 if(!punch.checkOut&&punch.checkIn>=payrollWorkDay(punch.date).highlightedDeparture){
  return {...punch,checkIn:'',checkOut:punch.checkIn};
 }
 return punch;
}

export const machineAttendanceDueTime='13:00:00+05:30';

export function machineAttendanceCutoff(date){
 const monday=new Date(date+'T00:00:00Z');
 monday.setUTCDate(monday.getUTCDate()+7-((monday.getUTCDay()+6)%7));
 return Date.parse(monday.toISOString().slice(0,10)+'T'+machineAttendanceDueTime);
}

export function machineAttendanceStatus(date,hasIn,hasOut,now){
 if(now<machineAttendanceCutoff(date)||hasIn&&hasOut)return '';
 return hasIn||hasOut?'Missed':'Absent';
}
