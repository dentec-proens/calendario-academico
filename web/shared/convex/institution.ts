import type { FunctionArgs } from 'convex/server';
import { convex, functions } from './client.ts';
import { request } from './errors.ts';

export const institution = {
  setCampusSei: (args: FunctionArgs<typeof functions.campuses.setCampusSei>) =>
    request(() => convex.mutation(functions.campuses.setCampusSei, args)),
  setCampusManualFlow: (args: FunctionArgs<typeof functions.campuses.setManualFlow>) =>
    request(() => convex.mutation(functions.campuses.setManualFlow, args)),
  saveCatalogue: (body: FunctionArgs<typeof functions.catalogue.saveCatalogue>['body']) =>
    request(() => convex.mutation(functions.catalogue.saveCatalogue, { body })),
  catalogueImpact: (body: FunctionArgs<typeof functions.catalogue.catalogueImpact>['body']) =>
    request(() => convex.query(functions.catalogue.catalogueImpact, { body })),
};
