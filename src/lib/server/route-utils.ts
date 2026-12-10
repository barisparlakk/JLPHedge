import "server-only";

import { NextResponse } from "next/server";
import { FIXTURE_CAPTURED_AT, isFixtureMode } from "./env";
import { sanitizeErrorMessage, UpstreamError } from "./http";

export interface ModeFields {
  mode: "live" | "fixture";
  capturedAt?: string;
}

export function getModeFields(): ModeFields {
  if (isFixtureMode()) {
    return {
      mode: "fixture",
      capturedAt: FIXTURE_CAPTURED_AT,
    };
  }
  return {
    mode: "live",
  };
}

export function jsonWithCache<T extends Record<string, unknown>>(
  body: T,
  ttlSec: number,
  status = 200,
): NextResponse {
  const headers: Record<string, string> = {};
  if (ttlSec > 0) {
    headers["Cache-Control"] =
      `s-maxage=${ttlSec}, stale-while-revalidate=${ttlSec * 2}`;
  } else {
    headers["Cache-Control"] = "no-store";
  }

  return NextResponse.json(
    {
      ...getModeFields(),
      ...body,
    },
    { status, headers },
  );
}

export function errorResponse(
  error: unknown,
  fallbackUpstream = "upstream",
): NextResponse {
  if (error instanceof UpstreamError) {
    return NextResponse.json(
      {
        ...getModeFields(),
        error: sanitizeErrorMessage(error.message),
        upstream: error.upstream,
      },
      {
        status: 502,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }

  const message =
    error instanceof Error
      ? sanitizeErrorMessage(error.message)
      : "Upstream request failed";

  return NextResponse.json(
    {
      ...getModeFields(),
      error: message,
      upstream: fallbackUpstream,
    },
    {
      status: 502,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
