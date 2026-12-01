import { McpServer } from '@modelcontextprotocol/server';
import { type ServerOptions, toolContext } from './context';
import { registerEvidenceRecord } from './tools/evidence-record';
import { registerFeedbackRecord } from './tools/feedback-record';
import { registerGraphGetConcept } from './tools/graph-get-concept';
import { registerGraphListConcepts } from './tools/graph-list-concepts';
import { registerHandoffsMarkDone } from './tools/handoffs-mark-done';
import { registerHandoffsPending } from './tools/handoffs-pending';
import { registerHandoffsSave } from './tools/handoffs-save';
import { registerMomentsRecord } from './tools/moments-record';
import { registerOfferDecline } from './tools/offer-decline';
import { registerOnboardingNext } from './tools/onboarding-next';
import { registerPathMap } from './tools/path-map';
import { registerPathUpdate } from './tools/path-update';
import { registerPing } from './tools/ping';
import { registerProfileAddDiscovered } from './tools/profile-add-discovered';
import { registerProfileProgress } from './tools/profile-progress';
import { registerProjectEnable } from './tools/project-enable';
import { registerProjectGraphStatus } from './tools/project-graph-status';
import { registerProjectGraphValidate } from './tools/project-graph-validate';
import { registerProjectGraphWrite } from './tools/project-graph-write';
import { registerProjectScan } from './tools/project-scan';
import { registerSessionDigest } from './tools/session-digest';
import { registerWalkthroughContext } from './tools/walkthrough-context';
import { registerWorkConcepts } from './tools/work-concepts';
import { PLUGIN_VERSION } from './version';

// Builds a fresh server with every tool registered. It must have no side effects: a 2026-era
// client can start a second copy of the server only to probe its protocol era.
export function createServer(options: ServerOptions = {}): McpServer {
  const ctx = toolContext(options);
  const server = new McpServer({ name: 'learning', version: PLUGIN_VERSION });
  registerPing(server);
  registerGraphListConcepts(server, ctx);
  registerGraphGetConcept(server, ctx);
  registerProjectGraphStatus(server, ctx);
  registerProjectGraphValidate(server, ctx);
  registerProjectGraphWrite(server, ctx);
  registerProjectScan(server, ctx);
  registerProjectEnable(server, ctx);
  registerEvidenceRecord(server, ctx);
  registerProfileProgress(server, ctx);
  registerProfileAddDiscovered(server, ctx);
  registerOnboardingNext(server, ctx);
  registerWorkConcepts(server, ctx);
  registerMomentsRecord(server, ctx);
  registerOfferDecline(server, ctx);
  registerHandoffsPending(server, ctx);
  registerSessionDigest(server, ctx);
  registerHandoffsSave(server, ctx);
  registerHandoffsMarkDone(server, ctx);
  registerFeedbackRecord(server, ctx);
  registerPathUpdate(server, ctx);
  registerPathMap(server, ctx);
  registerWalkthroughContext(server, ctx);
  return server;
}
