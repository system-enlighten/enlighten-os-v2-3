const attendance='SUPABASE_ATTENDANCE_WRITES';
const wih='SUPABASE_WIH_WRITES';
const vendor='SUPABASE_VENDOR_SCHEDULE_WRITES';

const attendanceActions=new Set(['saveStudioDay','saveSitePunchIn','deleteSitePunchIn']);
const wihActions=new Set(['assignDesignTask','startTask','pauseTask','resumeTask','completeTask','skipWorkflowSubtask',
  'createTaskRevisions','sharedWorkSession','reconcileWihProject','consolidateOpenDrawingTasks','reportingAssignment',
  'completeWorkflowChecklist','queueWorkflowTask','completeDashboardWork','acknowledgeWorkflowDrawing','saveWihPlan',
  'markNoCeiling','editDashboardDrawingCoverage']);
const vendorActions=new Set(['createVendorSchedule','reviewVendorSchedule','saveStudioOfferDatasheet','saveVendorScheduleProduct','saveVendorSpecAnnotations',
  'submitVendorSchedule','uploadVendorScheduleAsset']);
const luminaireVendorWrites=new Set(['createLuminaireInvitation','submitVendorLuminaireOffer']);

export function restrictedWriteGate(action,payload,env) {
  if(action==='employeeOperations'){
    if(payload.action==='punch')return restrictedWriteGate('saveStudioDay',{action:payload.direction},env);
    if(payload.action==='submitExpense')return restrictedWriteGate('assistantAccounts',{action:'save'},env);
  }
  const mode=payload.action;
  const attendanceWrite=attendanceActions.has(action)||
    action==='attendanceDay'&&!['read','workOptions','leaveList'].includes(mode)||
    action==='teamAvailability'&&mode!=='list'||['homeAgenda','siteVisitMom'].includes(action)&&mode!=='list';
  if (attendanceWrite&&env[attendance]!=='1') return attendance;
  const pausesWork=action==='saveStudioDay'&&['break','out'].includes(mode)||
    action==='attendanceDay'&&['confirmCheckout','correctTimes'].includes(mode);
  const wihWrite=wihActions.has(action)||pausesWork||action==='assistantWork'&&payload.command!=='list'||
    action==='assistantAccounts'&&['save','review','attachBill'].includes(mode)||
    action==='assignedWorkThread'&&['accept','comment'].includes(mode)||action==='studioBriefing'&&mode!=='read';
  if (wihWrite&&env[wih]!=='1') return wih;
  if ((vendorActions.has(action)||env.VERCEL_ENV==='production'&&luminaireVendorWrites.has(action))
      &&env[vendor]!=='1') return vendor;
  if (env.VERCEL_ENV==='production'&&action==='saveAccounts'&&payload.kind==='payroll'&&payload.isEdit!==true&&
      env.SUPABASE_PAYROLL_BACKFILL_VERIFIED!=='1') return 'SUPABASE_PAYROLL_BACKFILL_VERIFIED';
  if (env.VERCEL_ENV==='production'&&['saveMarketingRecord','saveSalesRecord','uploadSalesSitePhoto','saveSalesMockupRequest','sendSalesMockupRequest'].includes(action)
      &&env.SUPABASE_MARKETING_WRITES!=='1') return 'SUPABASE_MARKETING_WRITES';
  return '';
}
