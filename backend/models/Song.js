const mongoose = require('mongoose');
const logger = require('../utils/loggerUtils');

const youtubeMetadataSchema = new mongoose.Schema({
  channelId: String,
  channelTitle: String,
  description: String,
  publishedAt: Date,
  categoryId: String,
  tags: [String],
  thumbnailUrl: String,
  defaultLanguage: String,
  defaultAudioLanguage: String,
  durationSeconds: Number,
  viewCount: Number,
}, { _id: false });

const songSchema = new mongoose.Schema({
  videoId:    String,
  title:      String,
  artist:     String,
  composer:   String,
  album:      String,
  year:       String,
  youtubeMetadata: youtubeMetadataSchema,
  genre:      [String],
  language:   [String],
  playCount:  { type: Number, default: 0 },
  lastPlayed: Date,
  completedCount: { type: Number, default: 0 },
  skippedCount: { type: Number, default: 0 },
  favoriteCount: { type: Number, default: 0 },
  lastCompletedAt: Date,
}, { autoIndex: false });

songSchema.index(
  { videoId: 1 },
  {
    unique: true,
    name: 'videoId_unique',
    partialFilterExpression: { videoId: { $type: 'string' } },
  }
);

// 1) Attach a static to initialize your Atlas Search index
songSchema.statics.initSearchIndex = async function() {
  // `this` === the compiled Model, so `this.collection` is the raw MongoDB Collection
  await this.collection.createSearchIndex({
    name: 'default',
    definition: {
      mappings: {
        fields: {
          title:    { type: 'string' },
          artist:   { type: 'string' },
          composer: { type: 'string' },
          album:    { type: 'string' },
        }
      }
    }
  });
  logger.info('✅ Atlas Search index “default” is ready');
};

// 2) Compile & export your Model
const Song = mongoose.model('Song', songSchema);

module.exports = { Song, songSchema };
