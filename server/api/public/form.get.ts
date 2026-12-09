import { defineEventHandler } from 'h3';
import { guestForm } from '~/server/services/guest-tickets';
import { publicRateLimit } from '~/server/utils/public-rate-limit';

export default defineEventHandler(async event => {
  publicRateLimit(event);
  return guestForm();
});
