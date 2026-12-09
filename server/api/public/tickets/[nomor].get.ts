import { defineEventHandler, getQuery, getRouterParam } from 'h3';
import { getGuestTicket } from '~/server/services/guest-tickets';
import { publicRateLimit } from '~/server/utils/public-rate-limit';

export default defineEventHandler(async event => {
  publicRateLimit(event);
  return getGuestTicket(getRouterParam(event, 'nomor') || '', getQuery(event).k);
});
