class ProfileVideo {
  const ProfileVideo({
    required this.id,
    required this.title,
    required this.durationLabel,
    required this.views,
    required this.thumbnailUrl,
  });

  final String id;
  final String title;
  final String durationLabel;
  final int views;
  final String thumbnailUrl;

  factory ProfileVideo.fromJson(Map<String, Object?> json) {
    return ProfileVideo(
      id: _stringFrom(json['id']),
      title: _stringFrom(json['title']),
      durationLabel: _stringFrom(json['durationLabel']),
      views: _intFrom(json['views']),
      thumbnailUrl: _stringFrom(json['thumbnailUrl']),
    );
  }

  Map<String, Object?> toJson() => {
        'id': id,
        'title': title,
        'durationLabel': durationLabel,
        'views': views,
        'thumbnailUrl': thumbnailUrl,
      };
}

class UserProfile {
  const UserProfile({
    required this.id,
    required this.displayName,
    required this.username,
    required this.bio,
    required this.avatarUrl,
    required this.vCoins,
    required this.followers,
    required this.following,
    required this.uploadedVideos,
  });

  final String id;
  final String displayName;
  final String username;
  final String bio;
  final String avatarUrl;
  final int vCoins;
  final int followers;
  final int following;
  final List<ProfileVideo> uploadedVideos;

  factory UserProfile.fromJson(Map<String, Object?> json) {
    final videos =
        (json['uploadedVideos'] as List? ?? const <Object?>[]).map((item) {
      if (item is Map<String, Object?>) {
        return ProfileVideo.fromJson(item);
      }
      return const ProfileVideo(
        id: '',
        title: '',
        durationLabel: '00:00',
        views: 0,
        thumbnailUrl: '',
      );
    }).toList();

    return UserProfile(
      id: _stringFrom(json['id']),
      displayName: _stringFrom(json['displayName']),
      username: _stringFrom(json['username']),
      bio: _stringFrom(json['bio']),
      avatarUrl: _stringFrom(json['avatarUrl']),
      vCoins: _intFrom(json['vCoins']),
      followers: _intFrom(json['followers']),
      following: _intFrom(json['following']),
      uploadedVideos: videos,
    );
  }

  Map<String, Object?> toJson() => {
        'id': id,
        'displayName': displayName,
        'username': username,
        'bio': bio,
        'avatarUrl': avatarUrl,
        'vCoins': vCoins,
        'followers': followers,
        'following': following,
        'uploadedVideos':
            uploadedVideos.map((video) => video.toJson()).toList(),
      };
}

String _stringFrom(Object? value) => value is String ? value : '';

int _intFrom(Object? value) => value is num ? value.toInt() : 0;
