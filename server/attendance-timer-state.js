export const studioDate=timestamp=>new Intl.DateTimeFormat('en-CA',{
  timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'
}).format(new Date(timestamp));

export async function readTimerAttendance(tx,owner,day) {
  const rows=await tx.rows("SELECT cells FROM enlighten_operational.studio_attendance WHERE cells->>'key'=$1 LIMIT 2",
    [owner+'|'+day]);
  if (rows.length>1) throw Object.assign(new Error('Attendance record is duplicated.'),{statusCode:409});
  return rows[0]?.cells;
}
