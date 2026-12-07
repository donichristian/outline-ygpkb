"use strict";

/**
 * Cascades `ai_chat_sessions` when the owning user is permanently deleted.
 *
 * Users are soft deleted, so this only fires during the retention purge that
 * hard deletes AI chat data after the retention window. The
 * `ai_chat_messages.sessionId` foreign key already cascades, so removing a
 * session removes its messages with it.
 */
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    return queryInterface.sequelize.transaction(async (transaction) => {
      // Idempotent: the constraint is replaced in place, the column and its
      // index are left untouched.
      await queryInterface.sequelize.query(
        'ALTER TABLE "ai_chat_sessions" DROP CONSTRAINT IF EXISTS "ai_chat_sessions_userId_fkey";',
        { transaction }
      );
      await queryInterface.sequelize.query(
        `ALTER TABLE "ai_chat_sessions" ADD CONSTRAINT "ai_chat_sessions_userId_fkey"
          FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE;`,
        { transaction }
      );
    });
  },

  async down(queryInterface) {
    return queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(
        'ALTER TABLE "ai_chat_sessions" DROP CONSTRAINT IF EXISTS "ai_chat_sessions_userId_fkey";',
        { transaction }
      );
      await queryInterface.sequelize.query(
        `ALTER TABLE "ai_chat_sessions" ADD CONSTRAINT "ai_chat_sessions_userId_fkey"
          FOREIGN KEY ("userId") REFERENCES "users" ("id");`,
        { transaction }
      );
    });
  },
};
