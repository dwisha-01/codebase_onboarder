import type { z } from 'zod';
import {
  AskEventSchema,
  AskIndexStatusSchema,
  AskRequestSchema,
  AskResponseSchema,
  ConversationParamsSchema,
  ConversationResponseSchema,
  SemanticSearchQuerySchema,
  SemanticSearchResponseSchema,
} from './schemas/ask.js';
import {
  FileSymbolsQuerySchema,
  FileSymbolsResponseSchema,
  FlowQuerySchema,
  FlowResponseSchema,
  ModulesQuerySchema,
  ModulesResponseSchema,
  ReportResponseSchema,
} from './schemas/diagrams.js';
import {
  AccountResponseSchema,
  AuthUserResponseSchema,
  ChangePasswordRequestSchema,
  DeleteAccountRequestSchema,
  EndSessionsResponseSchema,
  ForgotPasswordRequestSchema,
  OkResponseSchema,
  ResetPasswordRequestSchema,
  UpdateAccountRequestSchema,
  LoginRequestSchema,
  LogoutResponseSchema,
  MeResponseSchema,
  SignupRequestSchema,
  TokenAuthResponseSchema,
  TokenGithubRequestSchema,
  GithubMobileLinkResponseSchema,
} from './schemas/auth.js';
import { HealthResponseSchema } from './schemas/health.js';
import { PullRequestRequestSchema, PullRequestResponseSchema } from './schemas/pull-request.js';
import { SetupGuideResponseSchema } from './schemas/setup.js';
import {
  InterviewPolishRequestSchema,
  InterviewPolishResponseSchema,
  InterviewResponseSchema,
} from './schemas/interview.js';
import { SymbolImpactQuerySchema, SymbolImpactResponseSchema } from './schemas/symbol-impact.js';
import {
  ArchitectureResponseSchema,
  DependenciesResponseSchema,
  EndpointsResponseSchema,
  FileContentQuerySchema,
  FileContentResponseSchema,
  FilesResponseSchema,
  GraphQuerySchema,
  GraphResponseSchema,
  ImpactQuerySchema,
  ImpactResponseSchema,
  OverviewQuerySchema,
  OverviewResponseSchema,
  RecentAnalysesQuerySchema,
  RecentAnalysesResponseSchema,
} from './schemas/read.js';
import {
  AnalysisIdParamsSchema,
  AnalysisStatusSchema,
  AnalyzeRequestSchema,
  AnalyzeResponseSchema,
} from './repository.js';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';

/**
 * One HTTP endpoint. The server registers routes from these definitions and the
 * web client derives its typed methods from them, so the two cannot drift apart.
 */
export interface EndpointDefinition {
  method: HttpMethod;
  /** Express-style path with `:name` parameters, e.g. `/api/repositories/:id/status`. */
  path: string;
  params?: z.ZodType<Record<string, string>>;
  query?: z.ZodType<Record<string, unknown>>;
  body?: z.ZodType;
  response: z.ZodType;
  /** Status code on success. Defaults to 200. */
  successStatus?: number;
}

const defineEndpoint = <const E extends EndpointDefinition>(endpoint: E): E => endpoint;

export const apiContract = {
  health: defineEndpoint({
    method: 'GET',
    path: '/healthz',
    response: HealthResponseSchema,
  }),
  me: defineEndpoint({
    method: 'GET',
    path: '/api/auth/me',
    response: MeResponseSchema,
  }),
  signup: defineEndpoint({
    method: 'POST',
    path: '/api/auth/signup',
    body: SignupRequestSchema,
    response: AuthUserResponseSchema,
    successStatus: 201,
  }),
  login: defineEndpoint({
    method: 'POST',
    path: '/api/auth/login',
    body: LoginRequestSchema,
    response: AuthUserResponseSchema,
  }),
  tokenSignup: defineEndpoint({
    method: 'POST',
    path: '/api/auth/token/signup',
    body: SignupRequestSchema,
    response: TokenAuthResponseSchema,
    successStatus: 201,
  }),
  tokenLogin: defineEndpoint({
    method: 'POST',
    path: '/api/auth/token/login',
    body: LoginRequestSchema,
    response: TokenAuthResponseSchema,
  }),
  tokenGithub: defineEndpoint({
    method: 'POST',
    path: '/api/auth/token/github',
    body: TokenGithubRequestSchema,
    response: TokenAuthResponseSchema,
  }),
  githubMobileLink: defineEndpoint({
    method: 'POST',
    path: '/api/auth/github/mobile-link',
    response: GithubMobileLinkResponseSchema,
  }),
  logout: defineEndpoint({
    method: 'POST',
    path: '/api/auth/logout',
    response: LogoutResponseSchema,
  }),
  forgotPassword: defineEndpoint({
    method: 'POST',
    path: '/api/auth/forgot-password',
    body: ForgotPasswordRequestSchema,
    response: OkResponseSchema,
  }),
  resetPassword: defineEndpoint({
    method: 'POST',
    path: '/api/auth/reset-password',
    body: ResetPasswordRequestSchema,
    response: AuthUserResponseSchema,
  }),
  account: defineEndpoint({
    method: 'GET',
    path: '/api/account',
    response: AccountResponseSchema,
  }),
  updateAccount: defineEndpoint({
    method: 'PUT',
    path: '/api/account',
    body: UpdateAccountRequestSchema,
    response: AccountResponseSchema,
  }),
  changePassword: defineEndpoint({
    method: 'POST',
    path: '/api/account/password',
    body: ChangePasswordRequestSchema,
    response: OkResponseSchema,
  }),
  endOtherSessions: defineEndpoint({
    method: 'POST',
    path: '/api/account/sessions/end-others',
    response: EndSessionsResponseSchema,
  }),
  disconnectGithub: defineEndpoint({
    method: 'DELETE',
    path: '/api/account/github',
    response: AccountResponseSchema,
  }),
  pullRequest: defineEndpoint({
    method: 'POST',
    path: '/api/repositories/:id/pull-request',
    params: AnalysisIdParamsSchema,
    body: PullRequestRequestSchema,
    response: PullRequestResponseSchema,
  }),
  deleteAccount: defineEndpoint({
    method: 'POST',
    path: '/api/account/delete',
    body: DeleteAccountRequestSchema,
    response: OkResponseSchema,
  }),
  analyzeRepository: defineEndpoint({
    method: 'POST',
    path: '/api/repositories/analyze',
    body: AnalyzeRequestSchema,
    response: AnalyzeResponseSchema,
    successStatus: 202,
  }),
  analysisStatus: defineEndpoint({
    method: 'GET',
    path: '/api/repositories/:id/status',
    params: AnalysisIdParamsSchema,
    response: AnalysisStatusSchema,
  }),
  retryAnalysis: defineEndpoint({
    method: 'POST',
    path: '/api/repositories/:id/retry',
    params: AnalysisIdParamsSchema,
    response: AnalyzeResponseSchema,
    successStatus: 202,
  }),
  recentAnalyses: defineEndpoint({
    method: 'GET',
    path: '/api/repositories',
    query: RecentAnalysesQuerySchema,
    response: RecentAnalysesResponseSchema,
  }),
  overview: defineEndpoint({
    method: 'GET',
    path: '/api/repositories/:id/overview',
    params: AnalysisIdParamsSchema,
    query: OverviewQuerySchema,
    response: OverviewResponseSchema,
  }),
  files: defineEndpoint({
    method: 'GET',
    path: '/api/repositories/:id/files',
    params: AnalysisIdParamsSchema,
    response: FilesResponseSchema,
  }),
  fileContent: defineEndpoint({
    method: 'GET',
    path: '/api/repositories/:id/files/content',
    params: AnalysisIdParamsSchema,
    query: FileContentQuerySchema,
    response: FileContentResponseSchema,
  }),
  dependencies: defineEndpoint({
    method: 'GET',
    path: '/api/repositories/:id/dependencies',
    params: AnalysisIdParamsSchema,
    response: DependenciesResponseSchema,
  }),
  graph: defineEndpoint({
    method: 'GET',
    path: '/api/repositories/:id/graph',
    params: AnalysisIdParamsSchema,
    query: GraphQuerySchema,
    response: GraphResponseSchema,
  }),
  impact: defineEndpoint({
    method: 'GET',
    path: '/api/repositories/:id/impact',
    params: AnalysisIdParamsSchema,
    query: ImpactQuerySchema,
    response: ImpactResponseSchema,
  }),
  architecture: defineEndpoint({
    method: 'GET',
    path: '/api/repositories/:id/architecture',
    params: AnalysisIdParamsSchema,
    response: ArchitectureResponseSchema,
  }),
  endpoints: defineEndpoint({
    method: 'GET',
    path: '/api/repositories/:id/endpoints',
    params: AnalysisIdParamsSchema,
    response: EndpointsResponseSchema,
  }),
  flow: defineEndpoint({
    method: 'GET',
    path: '/api/repositories/:id/flow',
    params: AnalysisIdParamsSchema,
    query: FlowQuerySchema,
    response: FlowResponseSchema,
  }),
  modules: defineEndpoint({
    method: 'GET',
    path: '/api/repositories/:id/modules',
    params: AnalysisIdParamsSchema,
    query: ModulesQuerySchema,
    response: ModulesResponseSchema,
  }),
  fileSymbols: defineEndpoint({
    method: 'GET',
    path: '/api/repositories/:id/symbols',
    params: AnalysisIdParamsSchema,
    query: FileSymbolsQuerySchema,
    response: FileSymbolsResponseSchema,
  }),
  symbolImpact: defineEndpoint({
    method: 'GET',
    path: '/api/repositories/:id/symbol-impact',
    params: AnalysisIdParamsSchema,
    query: SymbolImpactQuerySchema,
    response: SymbolImpactResponseSchema,
  }),
  setupGuide: defineEndpoint({
    method: 'GET',
    path: '/api/repositories/:id/setup',
    params: AnalysisIdParamsSchema,
    response: SetupGuideResponseSchema,
  }),
  interview: defineEndpoint({
    method: 'GET',
    path: '/api/repositories/:id/interview',
    params: AnalysisIdParamsSchema,
    response: InterviewResponseSchema,
  }),
  interviewPolish: defineEndpoint({
    method: 'POST',
    path: '/api/repositories/:id/interview/polish',
    params: AnalysisIdParamsSchema,
    body: InterviewPolishRequestSchema,
    response: InterviewPolishResponseSchema,
  }),
  report: defineEndpoint({
    method: 'GET',
    path: '/api/repositories/:id/report',
    params: AnalysisIdParamsSchema,
    response: ReportResponseSchema,
  }),
  askIndex: defineEndpoint({
    method: 'GET',
    path: '/api/repositories/:id/ask-index',
    params: AnalysisIdParamsSchema,
    response: AskIndexStatusSchema,
  }),
  semanticSearch: defineEndpoint({
    method: 'GET',
    path: '/api/repositories/:id/semantic-search',
    params: AnalysisIdParamsSchema,
    query: SemanticSearchQuerySchema,
    response: SemanticSearchResponseSchema,
  }),
  ask: defineEndpoint({
    method: 'POST',
    path: '/api/repositories/:id/ask',
    params: AnalysisIdParamsSchema,
    body: AskRequestSchema,
    response: AskResponseSchema,
  }),
  conversation: defineEndpoint({
    method: 'GET',
    path: '/api/repositories/:id/conversations/:conversationId',
    params: ConversationParamsSchema,
    response: ConversationResponseSchema,
  }),
} as const satisfies Record<string, EndpointDefinition>;

/**
 * Streaming endpoints (Server-Sent Events). Same request schemas as their JSON twins; every event
 * is validated against `event` on both sides.
 */
export const streamContract = {
  askStream: {
    method: 'POST',
    path: '/api/repositories/:id/ask/stream',
    params: AnalysisIdParamsSchema,
    body: AskRequestSchema,
    event: AskEventSchema,
  },
} as const;

export type ApiContract = typeof apiContract;
export type EndpointName = keyof ApiContract;
