import { db } from './supabase-db.js';
import { requireProject } from './permissions.js';
import { active, failure, projectChildren, projectRow, text } from './project-write-storage.js';
import { executionVisits, visitCoverageList } from './project-visits.js';
import {
  designMeetingVisitRows, executionVisitDefaults, projectWorkflowRows, workflowGroups,
} from '../src/workflow-meeting-choices.mjs';

async function projectMeetingStages(tx, project) {
  const projectId = String(project.projectId);
  if (['true', '1'].includes(text(project.completed).toLowerCase()) || /^completed$/i.test(text(project.projectStatus))) {
    return [];
  }

  const [workflow, visits, floors] = await Promise.all([
    projectChildren(tx, 'line_of_work', projectId, { readOnly: true }),
    executionVisits(tx, projectId),
    projectChildren(tx, 'floor_zones', projectId, { readOnly: true }),
  ]);
  const rows = workflow.map(row => row.cells).filter(row => active(row.active))
    .sort((a, b) => Number(a.seq || a.sourceRow || 0) - Number(b.seq || b.sourceRow || 0));
  const floorKeys = ['basement', 'gf', '1f', '2f', '3f', '4f', 'terrace', 'facade', 'landscape'];
  const scope = Object.fromEntries(floorKeys.filter(key => Object.hasOwn(project, key)).map(key => [key, project[key]]));
  if (Object.hasOwn(project, 'stiltFloor')) scope.stilt_floor = project.stiltFloor;
  const scopedProject = { id: projectId, scope, floorZones: floors.map(row => row.cells).filter(row => active(row.active)) };
  const saved = new Set(visits.map(visit => String(visit.visitPlanId)));
  const defaults = executionVisitDefaults(scopedProject).filter(visit => !saved.has(visit.visitPlanId));
  return designMeetingVisitRows(scopedProject, workflowGroups(projectWorkflowRows(rows)), [...visits, ...defaults])
    .filter(visit => (!text(visit.active) || active(visit.active)) && !active(visit.closed));
}

export async function listEmployeeMeetingChoices(payload, { user, database = db }) {
  const projectId = text(payload.projectId);
  const role = requireProject(user, projectId, { write: true });
  if (role !== 'Admin') return { canLink: false, stages: [] };
  const stages = await database.transaction(async tx => {
    const project = await projectRow(tx, projectId, { readOnly: true });
    if (!project) throw failure('Project not found.', 404);
    return projectMeetingStages(tx, project.cells);
  }, { readOnly: true });
  return { canLink: true, stages: stages.map(visit => ({
    id: visit.visitPlanId,
    stage: visit.milestone || visit.stage,
    title: visit.title || visit.visitType || visit.milestone,
    floors: visitCoverageList(visit.floors, visit.floor).join(' + '),
    scheduled: Boolean(visit.scheduledMeeting),
  })) };
}

export async function resolveEmployeeMeetingStage(tx, project, visitPlanId) {
  const visit = (await projectMeetingStages(tx, project)).find(row => row.visitPlanId === visitPlanId);
  if (!visit) throw failure('Choose an available meeting from this project’s Line of Work.', 404);
  if (visit.scheduledMeeting) throw failure('This meeting is already scheduled. Open it in Line of Work to change the time.', 409);
  return visit;
}
