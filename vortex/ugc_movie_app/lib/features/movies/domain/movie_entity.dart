class MovieEntity {
  const MovieEntity({
    required this.id,
    required this.title,
    required this.videoUrl,
    required this.thumbnailUrl,
    required this.creatorId,
    required this.creatorName,
    required this.creatorHandle,
    required this.caption,
    required this.likeCount,
    required this.commentCount,
  });

  final String id;
  final String title;
  final String videoUrl;
  final String thumbnailUrl;
  final String creatorId;
  final String creatorName;
  final String creatorHandle;
  final String caption;
  final int likeCount;
  final int commentCount;

  factory MovieEntity.fromJson(Map<String, Object?> json) {
    return MovieEntity(
      id: _stringFrom(json['id']),
      title: _stringFrom(json['title']),
      videoUrl: _stringFrom(json['videoUrl']),
      thumbnailUrl: _stringFrom(json['thumbnailUrl']),
      creatorId: _stringFrom(json['creatorId']),
      creatorName: _stringFrom(json['creatorName']),
      creatorHandle: _stringFrom(json['creatorHandle']),
      caption: _stringFrom(json['caption']),
      likeCount: _intFrom(json['likeCount']),
      commentCount: _intFrom(json['commentCount']),
    );
  }

  Map<String, Object?> toJson() => {
        'id': id,
        'title': title,
        'videoUrl': videoUrl,
        'thumbnailUrl': thumbnailUrl,
        'creatorId': creatorId,
        'creatorName': creatorName,
        'creatorHandle': creatorHandle,
        'caption': caption,
        'likeCount': likeCount,
        'commentCount': commentCount,
      };
}

String _stringFrom(Object? value) => value is String ? value : '';

int _intFrom(Object? value) => value is num ? value.toInt() : 0;
