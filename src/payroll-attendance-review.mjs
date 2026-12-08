export const attendanceEndpoints={in:'checkIn',out:'checkOut'};

export function attendanceSourceOptions(day,endpoint){
 const field=attendanceEndpoints[endpoint];
 const sources=['system','machine'].filter(source=>day[source]?.[field]);
 return sources.length?sources:['none'];
}

export function needsAttendanceChoices(day){
 return Boolean(day.system||day.machine||!day.holiday&&!day.dayOff&&!day.paidLeave||day.visits.length);
}

export function attendanceDaySelected(day,choices){
 if(!needsAttendanceChoices(day))return true;
 if(!Object.keys(attendanceEndpoints).every(endpoint=>attendanceSourceOptions(day,endpoint).includes(choices?.[endpoint])))return false;
 const start=day[choices.in]?.checkIn,end=day[choices.out]?.checkOut;
 return !start||!end||end>start;
}
