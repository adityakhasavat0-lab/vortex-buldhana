import 'dart:async';

import 'package:flutter/material.dart';

import '../data/message_repository.dart';
import '../domain/message_entity.dart';
import 'chat_screen.dart';

class MessagesScreen extends StatefulWidget {
  const MessagesScreen({
    required this.messageRepository,
    super.key,
  });

  final MessageRepository messageRepository;

  @override
  State<MessagesScreen> createState() => _MessagesScreenState();
}

class _MessagesScreenState extends State<MessagesScreen> {
  late Future<List<MessageConversation>> _conversations;

  @override
  void initState() {
    super.initState();
    _conversations = widget.messageRepository.fetchConversations();
  }

  @override
  void didUpdateWidget(covariant MessagesScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.messageRepository != widget.messageRepository) {
      _conversations = widget.messageRepository.fetchConversations();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Messages')),
      body: FutureBuilder<List<MessageConversation>>(
        future: _conversations,
        builder: (context, snapshot) {
          if (snapshot.hasError) {
            return _MessageStatus(
              message: 'Could not load conversations: ${snapshot.error}',
              onRetry: () => setState(
                () => _conversations =
                    widget.messageRepository.fetchConversations(),
              ),
            );
          }
          if (!snapshot.hasData) {
            return const Center(child: CircularProgressIndicator());
          }
          final conversations = snapshot.data!;
          if (conversations.isEmpty) {
            return const Center(child: Text('Your inbox is empty.'));
          }
          return ListView.separated(
            itemCount: conversations.length,
            separatorBuilder: (context, index) =>
                const Divider(height: 1, indent: 72),
            itemBuilder: (context, index) {
              final conversation = conversations[index];
              return ListTile(
                contentPadding:
                    const EdgeInsets.symmetric(horizontal: 18, vertical: 6),
                leading: _ParticipantAvatar(conversation: conversation),
                title: Text(
                  conversation.participantName,
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
                subtitle: Text(
                  conversation.lastMessage,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
                trailing: conversation.unreadCount > 0
                    ? CircleAvatar(
                        radius: 11,
                        backgroundColor: Theme.of(context).colorScheme.primary,
                        child: Text(
                          '${conversation.unreadCount}',
                          style: const TextStyle(
                            fontSize: 11,
                            color: Colors.white,
                          ),
                        ),
                      )
                    : null,
                onTap: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (context) => ChatScreen(
                      conversation: conversation,
                      messageRepository: widget.messageRepository,
                    ),
                  ),
                ),
              );
            },
          );
        },
      ),
    );
  }
}

class _ParticipantAvatar extends StatelessWidget {
  const _ParticipantAvatar({required this.conversation});

  final MessageConversation conversation;

  @override
  Widget build(BuildContext context) {
    final url = conversation.avatarUrl;
    if (url.isNotEmpty) {
      return CircleAvatar(
        foregroundImage: NetworkImage(url),
        onForegroundImageError: (exception, stackTrace) {},
        child: Text(_initial(conversation.participantName)),
      );
    }
    return CircleAvatar(child: Text(_initial(conversation.participantName)));
  }
}

String _initial(String name) => name.isEmpty ? '?' : name[0].toUpperCase();

class _MessageStatus extends StatelessWidget {
  const _MessageStatus({required this.message, required this.onRetry});

  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(message, textAlign: TextAlign.center),
            const SizedBox(height: 12),
            TextButton(onPressed: onRetry, child: const Text('Retry')),
          ],
        ),
      ),
    );
  }
}
