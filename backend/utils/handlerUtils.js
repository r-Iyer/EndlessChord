const logger = require('./loggerUtils');

// Generic error handler
const handleError = (res, error, message = 'Server error', statusCode = 500) => {
  logger.error(`[ERROR] ${message}:`, error);
  const responseMessage = statusCode === 400 || statusCode === 502
    ? error.message
    : message;
  return res.status(statusCode).json({ message: responseMessage });
};

// Generic response handler
const sendResponse = (res, data, statusCode = 200) => {
  return res.status(statusCode).json(data);
};

module.exports = {
  handleError,
  sendResponse
};
