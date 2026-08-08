import { Logger } from '@nestjs/common';

/**
 * Silences application logging during tests.
 *
 * Services log deliberately, and several tests exercise paths that log on
 * purpose. Left on, that output buries the test results and makes a real
 * failure hard to spot. Nothing asserts on log output, so nothing is lost.
 */
Logger.overrideLogger(false);
