import { parseArgs } from 'node:util';
import { startStorefrontChain } from './storefront-chain.mjs';

const { values } = parseArgs({ options: { 'reservation-ms': { type: 'string' }, 'gateway-fault': { type: 'string' } } });
const instance = await startStorefrontChain({
  ...(values['reservation-ms'] && { reservationMs: Number(values['reservation-ms']) }),
  ...(values['gateway-fault'] && { gatewayFault: values['gateway-fault'] }),
});
console.log(JSON.stringify({ storefront: instance.url, synthetic: true }));
await new Promise(resolve => {
  process.once('SIGINT', resolve);
  process.once('SIGTERM', resolve);
});
await instance.close();
