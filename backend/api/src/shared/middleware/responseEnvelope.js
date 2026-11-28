'use strict';

function sendSuccess(res, data = {}, status = 200, meta = {}) {
  const requestId = res.req?.requestId || null;
  return res.status(status).json({
    success: true,
    data,
    meta: {
      requestId,
      ...meta,
    },
  });
}

function sendPaginated(res, data = [], pagination = {}, meta = {}) {
  const requestId = res.req?.requestId || null;
  return res.status(200).json({
    success: true,
    data,
    meta: {
      requestId,
      pagination: {
        nextCursor: pagination.nextCursor ?? null,
        hasMore: Boolean(pagination.hasMore),
        total: pagination.total ?? undefined,
      },
      ...meta,
    },
  });
}

module.exports = { sendSuccess, sendPaginated };
