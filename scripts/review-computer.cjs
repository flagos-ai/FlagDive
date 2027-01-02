#!/usr/bin/env node
// Experimental opt-in sibling. The Phase 1 command has no delegation flags.
'use strict';
require('./smoke-computer.cjs').main(true).catch(e=>{console.error(e.message);process.exitCode=1});
