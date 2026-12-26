const { deleteAllChannelsInDb, insertChannelsInDb } = require('../helpers/channelHelpers');
const logger = require('./loggerUtils');

const channelSeeds = require('../config/channelSeeds');

async function reinitializeDatabase() {
  try {
    // Delete all channels
    const channelResult = await deleteAllChannelsInDb();
    logger.info(`Deleted channels`);

    // Create Channels
    await insertChannelsInDb(channelSeeds);
    
    logger.info('Database reinitialization complete!');
  } catch (error) {
    logger.error('Error during reinitialization:', error);
  }
}

module.exports = {reinitializeDatabase };
