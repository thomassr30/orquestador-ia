'use strict';
const { setTimeout: wait } = require('timers/promises');

class PipelineFailure extends Error {}
function idOf(value) {
  if (!/^[1-9][0-9]*$/.test(String(value))) throw Error('Respuesta sin identificador de solicitud válido.');
  return String(value);
}

async function create(provider, branch, base, step) {
  if (provider === 'gitlab') {
    const result = await step('Crear MR', 'glab api projects/:id/merge_requests --method POST -f source_branch=' +
      branch + ' -f target_branch=' + base + ' -f title=' + branch);
    return idOf(JSON.parse(result).iid);
  }
  if (provider === 'azure') {
    const result = await step('Crear PR', 'az repos pr create --detect true --source-branch ' + branch +
      ' --target-branch ' + base + ' --title ' + branch + ' --output json');
    return idOf(JSON.parse(result).pullRequestId);
  }
  const url = await step('Crear PR', 'gh pr create --fill --head ' + branch + ' --base ' + base);
  const match = url.match(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/(\d+)$/);
  if (!match) throw Error('Comprueba la URL del PR antes de continuar.');
  return idOf(match[1]);
}

function assertHead(actual, expected) {
  if (actual !== expected) throw Error('El PR apunta a otro commit.');
}

async function check(provider, id, head, step) {
  if (provider === 'gitlab') {
    const mr = JSON.parse(await step('Estado de MR', 'glab api projects/:id/merge_requests/' + id));
    assertHead(mr.sha, head);
    if (mr.state !== 'opened') throw Error('MR fuera de estado abierto.');
    const pipeline = mr.head_pipeline;
    if (!pipeline || pipeline.sha !== head) return false;
    if (pipeline.status === 'success') return true;
    if (['created','pending','running','preparing','waiting_for_resource','scheduled'].includes(pipeline.status)) return false;
    if (pipeline.status==='failed') throw new PipelineFailure('CI de GitLab sin aprobación.');
    throw Error('CI de GitLab sin aprobación.');
  }
  if (provider !== 'azure') throw Error('Proveedor desconocido.');
  const read = async () => {
    const pr = JSON.parse(await step('Estado del PR', 'az repos pr show --detect true --id ' + id + ' --output json'));
    assertHead(pr.lastMergeSourceCommit?.commitId, head);
    if (pr.status !== 'active') throw Error('PR fuera de estado activo.');
  };
  await read();
  const policies = JSON.parse(await step('Políticas de CI', 'az repos pr policy list --detect true --id ' + id + ' --output json'));
  const required = policies.filter(p => p.configuration?.isBlocking && p.configuration.isEnabled !== false);
  if (!required.some(p => p.configuration.settings?.buildDefinitionId)) throw Error('No consta una política de compilación obligatoria.');
  if (required.some(p => ['rejected','broken'].includes(p.status))) throw new PipelineFailure('CI de Azure rechazada.');
  if (!required.every(p => p.status === 'approved')) return false;
  await read();
  return true;
}

async function monitor(provider, value, head, step, pause = wait) {
  const id = idOf(value);
  if (provider === 'github') {
    const cmd = 'gh pr view ' + id + ' --json headRefOid --jq .headRefOid';
    assertHead(await step('Revisión del PR', cmd),head);
    try { await step('CI', 'gh pr checks ' + id + ' --watch --fail-fast'); }
    catch (error) {
      let checks;
      try { checks=JSON.parse(await step('Resultado CI','gh pr checks '+id+' --json bucket')); }
      catch { throw error; }
      assertHead(await step('Revisión de CI',cmd),head);
      if (checks.some(c=>c.bucket==='fail')) throw new PipelineFailure('CI falló en GitHub.');
      throw error;
    }
    assertHead(await step('Revisión de CI', cmd),head);
    return;
  }
  const end = Date.now() + 600000;
  for (let n = 0; n < 60 && Date.now() < end; n++) {
    if (await check(provider,id,head,step)) return;
    await pause(10000);
  }
  throw Error('CI pendiente tras agotar el tiempo de seguimiento.');
}
async function githubRun(value,head,step,expectedWorkflow) {
  const id=idOf(value);
  const read=async()=>{
    const data=JSON.parse(await step('GitHub Actions','gh run view '+id+' --json headSha,status,conclusion,workflowDatabaseId'));
    assertHead(data.headSha,head);
    if (expectedWorkflow && expectedWorkflow!==data.workflowDatabaseId) throw Error('Ejecución de otro flujo de GitHub Actions.');
    return data;
  };
  let run=await read();
  if (run.status!=='completed') {
    await step('Esperar CI','gh run watch '+id);
    run=await read();
  }
  if (run.status==='completed' && run.conclusion==='failure') {
    const error=new PipelineFailure('Ejecución de GitHub Actions sin aprobación.');
    error.workflow=run.workflowDatabaseId;
    throw error;
  }
  if (run.status!=='completed' || run.conclusion!=='success') throw Error('Ejecución de GitHub Actions sin aprobación.');
}
module.exports = { PipelineFailure, create, monitor, githubRun };
