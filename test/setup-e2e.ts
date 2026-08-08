import { Logger } from '@nestjs/common';
import { applyTestEnvironment } from './helpers/test-env';

applyTestEnvironment();

// Nothing asserts on log output, and several paths log deliberately. Left on,
// that output buries the results.
Logger.overrideLogger(false);
