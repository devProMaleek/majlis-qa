import assert from "node:assert/strict";
import { test } from "node:test";
import {
  QUESTION_MAX_LENGTH,
  QUESTION_MIN_LENGTH,
  normaliseQuestionBody,
  questionBodyProblem,
  questionLength,
} from "../../src/lib/questions/rules";

test("questions need 10 to 1,000 characters once surrounding whitespace is removed", () => {
  assert.equal(QUESTION_MIN_LENGTH, 10);
  assert.equal(QUESTION_MAX_LENGTH, 1000);
  assert.equal(questionBodyProblem("  short  "), "too_short"); // 5 chars after trim
  assert.equal(questionBodyProblem(""), "too_short");
  assert.equal(questionBodyProblem("What is tawakkul?"), null);
  assert.equal(questionBodyProblem("x".repeat(1000)), null);
  assert.equal(questionBodyProblem("x".repeat(1001)), "too_long");
  assert.equal(questionBodyProblem(`   ${"x".repeat(1000)}   `), null);
});

test("length counts Unicode code points, as the database does", () => {
  assert.equal(questionLength("😀".repeat(1000)), 1000); // Review Focus 5
  assert.equal(questionBodyProblem("😀".repeat(1001)), "too_long");
  assert.equal(questionLength("ما هو التوكل؟"), 13);
  assert.equal(questionLength("😀".repeat(3)), 3);
});

test("trimming uses the database's whitespace set, not JavaScript's", () => {
  // PostgreSQL's [[:space:]] includes NEL and U+001C–U+001F but not the BOM.
  assert.equal(normaliseQuestionBody("\u0085\u001cWhat is tawakkul?\u001f "), "What is tawakkul?");
  assert.equal(normaliseQuestionBody(" 　What is tawakkul?\t\n"), "What is tawakkul?");
  assert.equal(normaliseQuestionBody("﻿What is tawakkul?"), "﻿What is tawakkul?");
  assert.equal(normaliseQuestionBody("What is  tawakkul?"), "What is  tawakkul?");
});

test("characters the database cannot store are removed before counting", () => {
  assert.equal(normaliseQuestionBody("What\u0000 is tawakkul?"), "What is tawakkul?");
  assert.equal(normaliseQuestionBody("What \ud800is \udc00tawakkul?"), "What is tawakkul?");
  assert.equal(normaliseQuestionBody("Paired 😀 stays"), "Paired 😀 stays");
  assert.equal(questionLength("\u0000".repeat(20)), 0);
});

test("a very long paste is measured quickly", () => {
  const started = performance.now();
  assert.equal(questionBodyProblem(`${" ".repeat(200_000)}x${" ".repeat(200_000)}`), "too_short");
  assert.ok(performance.now() - started < 500);
});
