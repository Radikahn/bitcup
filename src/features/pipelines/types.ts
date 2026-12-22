/**
 * Pipelines shapes as the API really returns them. The spec leaves most of them empty
 * (`pipeline_state`, `pipeline_target`, `pipeline_trigger`), so these come from live responses.
 */
import type { Account, Link } from '@/api/models';

export type StateName = 'PENDING' | 'IN_PROGRESS' | 'COMPLETED';

export interface State {
  name: StateName | (string & {});
  /** Only when COMPLETED. */
  result?: { name: string; error?: { message?: string; key?: string } };
  /** RUNNING, PAUSED or HALTED while in progress; PENDING steps can be PAUSED too. */
  stage?: { name: string };
}

export type RefType = 'branch' | 'tag' | 'named_branch' | 'bookmark';

export interface Selector {
  type: 'default' | 'branches' | 'tags' | 'bookmarks' | 'pull-requests' | 'custom' | (string & {});
  pattern?: string;
}

export interface Target {
  type: 'pipeline_ref_target' | 'pipeline_commit_target' | 'pipeline_pullrequest_target' | (string & {});
  ref_type?: RefType;
  ref_name?: string;
  selector?: Selector;
  commit?: { hash: string; type?: string };
  /** Pull request targets only. */
  source?: string;
  destination?: string;
  destination_commit?: { hash: string };
  pullrequest?: { id: number | string; title?: string };
}

export interface Pipeline {
  type: 'pipeline';
  uuid: string;
  build_number: number;
  creator?: Account | null;
  target: Target;
  trigger?: { name?: string; type?: string };
  state: State;
  created_on: string;
  completed_on?: string | null;
  build_seconds_used?: number;
  duration_in_seconds?: number;
  has_variables?: boolean;
  links?: Record<string, Link>;
}

export interface Command {
  name?: string;
  command?: string;
}

export interface Step {
  type: 'pipeline_step';
  uuid: string;
  name?: string;
  state: State;
  trigger?: { type?: string };
  started_on?: string | null;
  completed_on?: string | null;
  duration_in_seconds?: number;
  build_seconds_used?: number;
  image?: { name?: string } | null;
  setup_commands?: Command[];
  script_commands?: Command[];
  teardown_commands?: Command[];
}

export interface Variable {
  uuid: string;
  key: string;
  /** Never present when secured. */
  value?: string;
  secured: boolean;
}

export interface Schedule {
  uuid: string;
  enabled: boolean;
  cron_pattern: string;
  target: Pick<Target, 'ref_type' | 'ref_name' | 'selector'> & { type?: string };
  created_on?: string;
}

export interface Cache {
  uuid: string;
  name: string;
  path?: string;
  file_size_bytes?: number;
  created_on?: string;
}

export interface Runner {
  uuid: string;
  name: string;
  labels: string[];
  state?: { status?: string; updated_on?: string; cordoned?: boolean };
  created_on?: string;
  /** `secret` is only in the response that created the runner. */
  oauth_client?: { id?: string; secret?: string };
}

export interface KnownHost {
  uuid: string;
  hostname: string;
  public_key: { key_type: string; key?: string; md5_fingerprint?: string; sha256_fingerprint?: string };
}

export type EnvironmentTier = 'Test' | 'Staging' | 'Production';

export interface Environment {
  uuid: string;
  name: string;
  slug?: string;
  rank?: number;
  environment_type?: { name: EnvironmentTier | (string & {}); rank?: number };
  lock?: { name?: string };
  restrictions?: { admin_only?: boolean };
  hidden?: boolean;
}

export interface Deployment {
  uuid: string;
  environment?: { uuid: string };
  state?: {
    name?: 'UNDEPLOYED' | 'IN_PROGRESS' | 'COMPLETED' | (string & {});
    /** Completed deployments: SUCCESSFUL, FAILED or STOPPED. */
    status?: { name?: string };
    started_on?: string;
    completed_on?: string;
    url?: string;
  };
  release?: {
    name?: string;
    url?: string;
    created_on?: string;
    commit?: { hash: string };
    pipeline?: { uuid: string };
  };
  /** Present on deployments made by a pipeline. */
  deployable?: { pipeline?: { uuid: string }; commit?: { hash: string }; name?: string; created_on?: string };
  last_update_time?: string;
}

export interface TestSummary {
  number_of_test_cases?: number;
  number_of_successful_test_cases?: number;
  number_of_failed_test_cases?: number;
  number_of_error_test_cases?: number;
  number_of_skipped_test_cases?: number;
}
export interface TestCase {
  uuid: string;
  name?: string;
  fully_qualified_name?: string;
  status?: 'SUCCESSFUL' | 'FAILED' | 'ERROR' | 'SKIPPED' | (string & {});
  duration?: string;
}
export interface TestCaseReason {
  message?: string;
  output?: string;
  stack_trace?: string;
}

export interface Report {
  uuid: string;
  external_id?: string;
  title: string;
  details?: string;
  reporter?: string;
  link?: string;
  report_type?: 'SECURITY' | 'COVERAGE' | 'TEST' | 'BUG';
  result?: 'PASSED' | 'FAILED' | 'PENDING';
  data?: ReportDatum[];
}
export interface ReportDatum {
  title: string;
  type?: 'BOOLEAN' | 'DATE' | 'DURATION' | 'LINK' | 'NUMBER' | 'PERCENTAGE' | 'TEXT';
  value: boolean | number | string | { text?: string; href?: string };
}
export interface Annotation {
  uuid: string;
  annotation_type?: string;
  path?: string;
  line?: number;
  summary?: string;
  details?: string;
  severity?: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  link?: string;
}
