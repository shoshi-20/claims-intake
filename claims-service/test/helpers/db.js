import {beforeAll, afterAll} from 'vitest';
import mongoose from 'mongoose';
import {MongoMemoryServer} from 'mongodb-memory-server';

// Runs the test file against a throwaway in-memory MongoDB, so queries behave as in production.
// Call once at the top level of a test file. The long timeout covers the first-run binary download.
export const useTestDatabase = () => {
  let mongo;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
  }, 60_000);

  afterAll(async () => {
    await mongoose.disconnect();
    await mongo?.stop();
  });
};
