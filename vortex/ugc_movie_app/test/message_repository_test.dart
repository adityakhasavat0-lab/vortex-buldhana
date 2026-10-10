import 'package:flutter_test/flutter_test.dart';
import 'package:ugc_movie_app/features/messaging/data/message_repository.dart';

void main() {
  group('DemoMessageRepository', () {
    test('stores sent messages and updates conversation preview', () async {
      final repository = DemoMessageRepository();
      const conversationId = 'conversation-001';

      final sent = await repository.sendMessage(
        conversationId: conversationId,
        text: '  Hello from Vortex  ',
      );
      final messages = await repository.fetchMessages(conversationId);
      final conversations = await repository.fetchConversations();
      final conversation = conversations.firstWhere(
        (item) => item.id == conversationId,
      );

      expect(sent.text, 'Hello from Vortex');
      expect(messages.last.id, sent.id);
      expect(conversation.lastMessage, 'Hello from Vortex');
    });

    test('rejects empty messages and unknown conversations', () async {
      final repository = DemoMessageRepository();

      await expectLater(
        repository.sendMessage(
          conversationId: 'conversation-001',
          text: '   ',
        ),
        throwsArgumentError,
      );
      await expectLater(
        repository.sendMessage(
          conversationId: 'missing',
          text: 'Hello',
        ),
        throwsArgumentError,
      );
    });
  });
}
