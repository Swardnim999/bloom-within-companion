import { afterEach, beforeEach, mock } from "bun:test";
import * as queryNamespace from "@tanstack/react-query";

const GENUINE_QUERY_SYMBOL = Symbol.for("bloom.test.genuineReactQuery");
const QUERY_MOCK_REGISTERED_SYMBOL = Symbol.for("bloom.test.queryMockRegistered");

type QueryExports = typeof queryNamespace;

export interface MockQueryClient {
  cancelQueries: () => Promise<void>;
  clear: () => void;
}

function captureGenuineQuery(): QueryExports {
  const g = globalThis as Record<symbol, unknown>;
  const existing = g[GENUINE_QUERY_SYMBOL] as QueryExports | undefined;
  if (existing) {
    return existing;
  }

  if ("QueryClient" in queryNamespace && "useQueryClient" in queryNamespace) {
    const snapshot = Object.freeze({ ...queryNamespace }) as QueryExports;
    g[GENUINE_QUERY_SYMBOL] = snapshot;
    return snapshot;
  }

  throw new Error(
    "[@/test/query-mock] @tanstack/react-query was replaced before genuine exports could be captured. Import '@/test/query-mock' before mocking.",
  );
}

const GENUINE_QUERY = captureGenuineQuery();

let activeQueryClientFactory: (() => MockQueryClient) | null = null;

const DEFAULT_MOCK_QUERY_CLIENT: MockQueryClient = {
  cancelQueries: async () => {},
  clear: () => {},
};

function ScopedUseQueryClient() {
  if (!activeQueryClientFactory) {
    return GENUINE_QUERY.useQueryClient();
  }
  return activeQueryClientFactory();
}

function ensureQueryModuleMockRegistered(): void {
  const g = globalThis as Record<symbol, unknown>;
  if (g[QUERY_MOCK_REGISTERED_SYMBOL]) {
    return;
  }

  mock.module("@tanstack/react-query", () => ({
    ...GENUINE_QUERY,
    useQueryClient: ScopedUseQueryClient,
  }));

  g[QUERY_MOCK_REGISTERED_SYMBOL] = true;
}

ensureQueryModuleMockRegistered();

export function getGenuineQueryExports(): QueryExports {
  return GENUINE_QUERY;
}

export function applyQueryClientMock(factory: () => MockQueryClient = () => DEFAULT_MOCK_QUERY_CLIENT): void {
  ensureQueryModuleMockRegistered();
  activeQueryClientFactory = factory;
}

export function resetQueryClientMock(): void {
  activeQueryClientFactory = null;
}

export function isQueryClientMockActive(): boolean {
  return activeQueryClientFactory !== null;
}

/**
 * Installs a scoped `useQueryClient` mock in `beforeEach` and restores
 * real `@tanstack/react-query` delegation in `afterEach`.
 */
export function useQueryClientMock(
  factory: () => MockQueryClient = () => DEFAULT_MOCK_QUERY_CLIENT,
): void {
  ensureQueryModuleMockRegistered();

  beforeEach(() => {
    applyQueryClientMock(factory);
  });

  afterEach(() => {
    resetQueryClientMock();
  });
}
