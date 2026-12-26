const Channel = require('../models/Channel');
const logger = require('../utils/loggerUtils');

/**
* Fetch all channels from the database.
* @returns {Promise<Array>} Array of channel documents
*/
const getChannelsInDb = async () => {
  const channels = await Channel.find().exec();
  logger.debug(`[getChannelsInDb] Retrieved ${channels.length} channels`);
  return channels;
};

/**
* Fetch a single channel by its ID.
* @param {string} channelId - The channel ID
* @returns {Promise<Object|null>} Channel document or null if not found
*/
const getChannelsInDbById = async (channelId) => {
  if (!channelId) return null;

  const channel = await Channel.findById(channelId).exec();
  logger.debug(`[getChannelsInDbById] Retrieved channel: ${channel ? channel.name : 'not found'}`);
  return channel;
};

/**
* Delete all channels from the database.
*/
const deleteAllChannelsInDb = async () => {
  const result = await Channel.deleteMany({});
  logger.debug(`[deleteAllChannelsInDb] Deleted ${result.deletedCount} channels`);
  return result;
};

/**
* Insert multiple channels into the database.
* @param {Array} channelSeeds - Array of channel documents
*/
const insertChannelsInDb = async (channelSeeds) => {
  const channels = await Channel.insertMany(channelSeeds);
  logger.debug('[insertChannelsInDb] Channels created.');
  return channels;
};

module.exports = {
  getChannelsInDb,
  getChannelsInDbById,
  deleteAllChannelsInDb,
  insertChannelsInDb
};
