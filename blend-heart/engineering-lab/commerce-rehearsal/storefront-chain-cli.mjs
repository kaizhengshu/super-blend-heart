import { parseArgs } from 'node:util';
import { startStorefrontChain } from './storefront-chain.mjs';

const { values } = parseArgs({ options: { 'reservation-ms': { type: 'string' }, 'gateway-fault': { type: 'string' }, 'state-file': { type:'string' }, port: {type:'string'} } });
const instance = await startStorefrontChain({
  ...(values['reservation-ms'] && { reservationMs: Number(values['reservation-ms']) }),
  ...(values['gateway-fault'] && { gatewayFault: values['gateway-fault'] }),
  ...(values['state-file'] && { stateFile: values['state-file'] }),
  ...(values.port && { port:Number(values.port) }),
});
console.log(JSON.stringify({ storefront: instance.url, synthetic: true }));
await new Promise(resolve => {
  process.once('SIGINT', resolve);
  process.once('SIGTERM', resolve);
});
await instance.close();
