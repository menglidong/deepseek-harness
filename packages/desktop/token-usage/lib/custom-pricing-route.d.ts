import type { WebRoute } from '@deepseek-ai/dsh-host-webserver';
import { CustomPricingService } from './custom-pricing-service.ts';
import { type RouteGuardOptions } from './stats-route.ts';
import { type LoggerLike } from './log.ts';
/** One local endpoint: list/inspect, save/update, delete custom model prices. No GET mutations. */
export declare function createCustomPricingRoute(service: CustomPricingService, logger?: LoggerLike, options?: RouteGuardOptions): WebRoute;
//# sourceMappingURL=custom-pricing-route.d.ts.map