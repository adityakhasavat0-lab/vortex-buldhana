class MessageConversation {
  const MessageConversation({
    required this.id,
    required this.participantId,
    required this.participantName,
    required this.avatarUrl,
    required this.lastMessage,
    required this.updatedAt,
    required this.unreadCount,
  });

  final String id;
  final String participantId;
  final String participantName;
  final String avatarUrl;
  final String lastMessage;
  final DateTime updatedAt;
  final int unreadCount;

  factory MessageConversation.fromJson(Map<String, Object?> json) {
    return MessageConversation(
      id: _stringFrom(json['id']),
      participantId: _stringFrom(json['participantId']),
      participantName: _stringFrom(json['participantName']),
      avatarUrl: _stringFrom(json['avatarUrl']),
      lastMessage: _stringFrom(json['lastMessage']),
      updatedAt: DateTime.tryParse(_stringFrom(json['updatedAt'])) ??
          DateTime.fromMillisecondsSinceEpoch(0, isUtc: true),
      unreadCount: _intFrom(json['unreadCount']),
    );
  }

  Map<String, Object?> toJson() => {
        'id': id,
        'participantId': participantId,
        'participantName': participantName,
        'avatarUrl': avatarUrl,
        'lastMessage': lastMessage,
        'updatedAt': updatedAt.toIso8601String(),
        'unreadCount': unreadCount,
      };
}

class ChatMessage {
  const ChatMessage({
    required this.id,
    required this.conversationId,
    required this.senderId,
    required this.text,
    required this.sentAt,
  });

  final String id;
  final String conversationId;
  final String senderId;
  final String text;
  final DateTime sentAt;

  factory ChatMessage.fromJson(Map<String, Object?> json) {
    return ChatMessage(
      id: _stringFrom(json['id']),
      conversationId: _stringFrom(json['conversationId']),
      senderId: _stringFrom(json['senderId']),
      text: _stringFrom(json['text']),
      sentAt: DateTime.tryParse(_stringFrom(json['sentAt'])) ??
          DateTime.fromMillisecondsSinceEpoch(0, isUtc: true),
    );
  }

  Map<String, Object?> toJson() => {
        'id': id,
        'conversationId': conversationId,
        'senderId': senderId,
        'text': text,
        'sentAt': sentAt.toIso8601String(),
      };
}

String _stringFrom(Object? value) => value is String ? value : '';

int _intFrom(Object? value) => value is num ? value.toInt() : 0;
