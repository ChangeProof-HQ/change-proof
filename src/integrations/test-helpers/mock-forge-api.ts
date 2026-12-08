import type {
  ForgeApiProvider,
  ForgeRequester,
  TransportHeaders,
  TransportRequestInit,
  TransportResponse,
} from '../transport';

export interface RecordedCall {
  authContext: 'user' | 'app';
  product: 'jira' | 'confluence' | 'teamwork-graph';
  path: string;
  init?: TransportRequestInit;
}

export interface MockResponseSpec {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
  throwError?: Error;
}

export function createMockHeaders(map: Record<string, string> = {}): TransportHeaders {
  const normalized = new Map<string, string>(
    Object.entries(map).map(([k, v]) => [k.toLowerCase(), v]),
  );
  return {
    get(name: string) {
      return normalized.get(name.toLowerCase()) ?? null;
    },
  };
}

export function createMockResponse(spec: MockResponseSpec): TransportResponse {
  return {
    status: spec.status,
    headers: createMockHeaders(spec.headers),
    async json() {
      return spec.body;
    },
    async text() {
      return typeof spec.body === 'string' ? spec.body : JSON.stringify(spec.body ?? '');
    },
  };
}

export type MockHandler = (call: RecordedCall) => MockResponseSpec | Promise<MockResponseSpec>;

export function createMockForgeApi(handler: MockHandler): {
  api: ForgeApiProvider;
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];

  function makeRequester(authContext: 'user' | 'app'): ForgeRequester {
    async function invoke(
      product: 'jira' | 'confluence' | 'teamwork-graph',
      path: string,
      init?: TransportRequestInit,
    ): Promise<TransportResponse> {
      const call: RecordedCall = { authContext, product, path, init };
      calls.push(call);
      const spec = await handler(call);
      if (spec.throwError) {
        throw spec.throwError;
      }
      return createMockResponse(spec);
    }

    return {
      requestJira: (path, init) => invoke('jira', path, init),
      requestConfluence: (path, init) => invoke('confluence', path, init),
      requestGraph: (path, init) => invoke('teamwork-graph', path, init),
      ...(authContext === 'user'
        ? {
            requestTeamworkGraph: (query, variables, operationName, extensions, headers) =>
              invoke('teamwork-graph', '/graphql/twg', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  ...headers,
                },
                body: JSON.stringify({
                  query,
                  ...(variables ? { variables } : {}),
                  ...(operationName ? { operationName } : {}),
                  ...(extensions ? { extensions } : {}),
                }),
              }),
          }
        : {}),
    };
  }

  return {
    api: {
      asUser: () => makeRequester('user'),
      asApp: () => makeRequester('app'),
    },
    calls,
  };
}
