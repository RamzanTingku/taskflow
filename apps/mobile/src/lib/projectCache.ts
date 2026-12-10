import type { ProjectDTO } from "@taskflow/shared";

/** Last loaded copy of each open project, so the ticket sheet opens instantly. */
export const projectCache = new Map<string, ProjectDTO>();
