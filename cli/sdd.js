#!/usr/bin/env node
'use strict';
// Comando corto del orquestador: «sdd <subcomando> …» es lo mismo que
// node "~/.sdd-orquestador/bin/sdd-harness.js" <subcomando> …
// El instalador lo registra con «npm install -g» desde ~/.sdd-orquestador/cli, así npm crea el acceso en cada sistema
// (sdd.cmd en Windows). Siempre ejecuta la copia instalada, que es la que protege las sesiones.
require('../bin/sdd-harness.js');
