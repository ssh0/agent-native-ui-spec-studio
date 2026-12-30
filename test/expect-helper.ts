// Minimal Vitest-style assertion helper backed by `node:assert/strict` for ported domain tests.

import assert from "node:assert/strict";
import { it } from "node:test";

export function itEach<A, B>(cases: readonly (readonly [A, B])[]): (name: string, fn: (a: A, b: B) => void) => void;
export function itEach<T>(cases: readonly T[]): (name: string, fn: (arg: T) => void) => void;
export function itEach(cases: readonly unknown[]) {
	return (name: string, fn: (...args: never[]) => void) => {
		for (const entry of cases) {
			const label = name.replace("%s", String(entry)).replace("%j", JSON.stringify(entry));
			it(label, () => {
				if (Array.isArray(entry) && fn.length >= 2) {
					(fn as (...args: unknown[]) => void)(...entry);
				} else {
					(fn as (arg: unknown) => void)(entry);
				}
			});
		}
	};
}

const MATCHER_TAG = Symbol("matcher");

type CustomMatcher = {
	readonly [MATCHER_TAG]: true;
	readonly match: (actual: unknown) => boolean;
	readonly label: string;
};

function isMatcher(value: unknown): value is CustomMatcher {
	return typeof value === "object" && value !== null && MATCHER_TAG in value;
}

function deepMatch(actual: unknown, expected: unknown): boolean {
	if (isMatcher(expected)) return expected.match(actual);
	if (Object.is(actual, expected)) return true;
	if (actual instanceof Map && expected instanceof Map) {
		if (actual.size !== expected.size) return false;
		for (const [key, val] of expected.entries()) {
			if (!actual.has(key) || !deepMatch(actual.get(key), val)) return false;
		}
		return true;
	}
	if (actual instanceof Set && expected instanceof Set) {
		if (actual.size !== expected.size) return false;
		for (const item of expected) {
			if (!actual.has(item)) return false;
		}
		return true;
	}
	if (Array.isArray(expected)) {
		if (!Array.isArray(actual) || actual.length !== expected.length) return false;
		return expected.every((item, index) => deepMatch(actual[index], item));
	}
	if (typeof expected === "object" && expected !== null && typeof actual === "object" && actual !== null) {
		const expectedKeys = Object.keys(expected as Record<string, unknown>);
		const actualKeys = Object.keys(actual as Record<string, unknown>);
		if (expectedKeys.length !== actualKeys.length) return false;
		return expectedKeys.every(
			(key) =>
				Object.hasOwn(actual, key) &&
				deepMatch((actual as Record<string, unknown>)[key], (expected as Record<string, unknown>)[key]),
		);
	}
	return false;
}

function objectSubsetMatch(actual: unknown, expected: Record<string, unknown>): boolean {
	if (typeof actual !== "object" || actual === null) return false;
	return Object.entries(expected).every(([key, val]) => {
		if (!Object.hasOwn(actual, key)) return false;
		const actualVal = (actual as Record<string, unknown>)[key];
		if (
			typeof val === "object" &&
			val !== null &&
			!Array.isArray(val) &&
			!isMatcher(val) &&
			!(val instanceof Map) &&
			!(val instanceof Set)
		) {
			return objectSubsetMatch(actualVal, val as Record<string, unknown>);
		}
		return deepMatch(actualVal, val);
	});
}

function hasPath(obj: unknown, path: string): boolean {
	const parts = path.split(".");
	let current: unknown = obj;
	for (const part of parts) {
		if (typeof current !== "object" || current === null || !(part in current)) return false;
		current = (current as Record<string, unknown>)[part];
	}
	return true;
}

function getPath(obj: unknown, path: string): unknown {
	const parts = path.split(".");
	let current: unknown = obj;
	for (const part of parts) {
		if (typeof current !== "object" || current === null) return undefined;
		current = (current as Record<string, unknown>)[part];
	}
	return current;
}

function makeMatchers(actual: unknown, negated: boolean) {
	const check = (passed: boolean, message: string) => {
		if (negated ? passed : !passed) assert.fail(message);
	};
	return {
		toBe(expected: unknown) {
			if (negated) assert.notStrictEqual(actual, expected);
			else assert.strictEqual(actual, expected);
		},
		toEqual(expected: unknown) {
			check(
				deepMatch(actual, expected),
				`Expected ${JSON.stringify(actual)} ${negated ? "not " : ""}to equal ${JSON.stringify(expected)}`,
			);
		},
		toBeUndefined() {
			check(actual === undefined, `Expected ${String(actual)} ${negated ? "not " : ""}to be undefined`);
		},
		toBeNull() {
			check(actual === null, `Expected ${String(actual)} ${negated ? "not " : ""}to be null`);
		},
		toBeGreaterThan(expected: number) {
			check(
				typeof actual === "number" && actual > expected,
				`Expected ${String(actual)} ${negated ? "not " : ""}> ${expected}`,
			);
		},
		toBeGreaterThanOrEqual(expected: number) {
			check(
				typeof actual === "number" && actual >= expected,
				`Expected ${String(actual)} ${negated ? "not " : ""}>= ${expected}`,
			);
		},
		toBeLessThan(expected: number) {
			check(
				typeof actual === "number" && actual < expected,
				`Expected ${String(actual)} ${negated ? "not " : ""}< ${expected}`,
			);
		},
		toBeLessThanOrEqual(expected: number) {
			check(
				typeof actual === "number" && actual <= expected,
				`Expected ${String(actual)} ${negated ? "not " : ""}<= ${expected}`,
			);
		},
		toHaveLength(expected: number) {
			const len = (actual as { length?: number } | null | undefined)?.length;
			check(len === expected, `Expected length ${String(len)} ${negated ? "not " : ""}to be ${expected}`);
		},
		toContain(expected: unknown) {
			if (typeof actual === "string") {
				check(
					actual.includes(String(expected)),
					`Expected "${actual}" ${negated ? "not " : ""}to contain "${String(expected)}"`,
				);
				return;
			}
			if (Array.isArray(actual)) {
				check(
					actual.some((item) => item === expected),
					`Expected array ${negated ? "not " : ""}to contain ${String(expected)}`,
				);
				return;
			}
			assert.fail(`toContain called on unsupported type: ${typeof actual}`);
		},
		toContainEqual(expected: unknown) {
			check(
				Array.isArray(actual) && actual.some((item) => deepMatch(item, expected)),
				`Expected array ${negated ? "not " : ""}to contain equal ${JSON.stringify(expected)}`,
			);
		},
		toMatch(pattern: RegExp | string) {
			const re = typeof pattern === "string" ? new RegExp(pattern) : pattern;
			check(
				typeof actual === "string" && re.test(actual),
				`Expected "${String(actual)}" ${negated ? "not " : ""}to match ${String(re)}`,
			);
		},
		toMatchObject(expected: Record<string, unknown>) {
			check(
				objectSubsetMatch(actual, expected),
				`Expected ${JSON.stringify(actual)} ${negated ? "not " : ""}to match object ${JSON.stringify(expected)}`,
			);
		},
		toHaveProperty(path: string, ...expectedArgs: [expectedValue?: unknown]) {
			const exists = hasPath(actual, path);
			if (expectedArgs.length === 0) {
				check(exists, `Expected object ${negated ? "not " : ""}to have property "${path}"`);
				return;
			}
			const expectedValue = expectedArgs[0];
			const matches = exists && deepMatch(getPath(actual, path), expectedValue);
			check(
				matches,
				`Expected property "${path}" ${negated ? "not " : ""}to equal ${JSON.stringify(expectedValue)}`,
			);
		},
		toThrow(expected?: string | RegExp) {
			if (typeof actual !== "function") assert.fail("toThrow requires a function");
			let threw = false;
			let thrown: unknown;
			try {
				(actual as () => unknown)();
			} catch (err) {
				threw = true;
				thrown = err;
			}
			if (!threw) {
				check(false, "Expected function to throw");
				return;
			}
			if (expected === undefined) {
				check(true, "Expected function not to throw");
				return;
			}
			const text = thrown instanceof Error ? thrown.message : String(thrown);
			const matched = typeof expected === "string" ? text.includes(expected) : expected.test(text);
			check(matched, `Expected thrown error "${text}" ${negated ? "not " : ""}to match ${String(expected)}`);
		},
	};
}

export function expect(actual: unknown, _message?: string) {
	return {
		...makeMatchers(actual, false),
		not: makeMatchers(actual, true),
	};
}

expect.stringContaining = (substring: string): CustomMatcher => ({
	[MATCHER_TAG]: true,
	label: `stringContaining(${substring})`,
	match: (actual) => typeof actual === "string" && actual.includes(substring),
});

expect.objectContaining = (subset: Record<string, unknown>): CustomMatcher => ({
	[MATCHER_TAG]: true,
	label: "objectContaining",
	match: (actual) => objectSubsetMatch(actual, subset),
});

expect.arrayContaining = (items: unknown[]): CustomMatcher => ({
	[MATCHER_TAG]: true,
	label: "arrayContaining",
	match: (actual) => Array.isArray(actual) && items.every((item) => actual.some((entry) => deepMatch(entry, item))),
});
