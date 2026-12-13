import { documentationRules } from "./documentation.js";
import { readmeStructureRule } from "./documentation.js";
import { communityRules } from "./community.js";
import { developmentRules } from "./development.js";
import { testingRules } from "./testing.js";
import type { AuditRule } from "../core/scanner.js";

export const repositoryRules: readonly AuditRule[] = Object.freeze([
  ...documentationRules,
  readmeStructureRule,
  ...communityRules,
  ...testingRules,
  ...developmentRules,
]);
