import { findDuplicateActiveCaseGroups } from "./duplicates.js";
self.onmessage = e => self.postMessage(findDuplicateActiveCaseGroups(e.data).map(g => g.map(c => c.id)));
