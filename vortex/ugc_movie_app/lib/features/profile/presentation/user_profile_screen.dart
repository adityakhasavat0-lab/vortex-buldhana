import 'package:flutter/material.dart';

import '../../../core/utils/count_formatter.dart';
import '../../messaging/data/message_repository.dart';
import '../../messaging/presentation/messages_screen.dart';
import '../data/profile_repository.dart';
import '../domain/user_profile.dart';

class UserProfileScreen extends StatelessWidget {
  const UserProfileScreen({
    required this.profileRepository,
    required this.messageRepository,
    super.key,
  });

  final UserProfileRepository profileRepository;
  final MessageRepository messageRepository;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Profile'),
        actions: [
          IconButton(
            tooltip: 'Messages',
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute<void>(
                builder: (context) => MessagesScreen(
                  messageRepository: messageRepository,
                ),
              ),
            ),
            icon: const Icon(Icons.chat_bubble_outline_rounded),
          ),
        ],
      ),
      body: FutureBuilder<UserProfile>(
        future: profileRepository.fetchProfile(),
        builder: (context, snapshot) {
          if (snapshot.connectionState == ConnectionState.waiting) {
            return const Center(child: CircularProgressIndicator());
          }
          if (snapshot.hasError || !snapshot.hasData) {
            return Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Text(
                  'Unable to load profile: ${snapshot.error ?? 'No profile data available'}',
                  textAlign: TextAlign.center,
                ),
              ),
            );
          }

          return _ProfileBody(
            profile: snapshot.data!,
            messageRepository: messageRepository,
          );
        },
      ),
    );
  }
}

class _ProfileBody extends StatelessWidget {
  const _ProfileBody({
    required this.profile,
    required this.messageRepository,
  });

  final UserProfile profile;
  final MessageRepository messageRepository;

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 10, 20, 28),
      children: [
        Row(
          crossAxisAlignment: CrossAxisAlignment.center,
          children: [
            CircleAvatar(
              radius: 42,
              backgroundColor: const Color(0xFF8B5CF6),
              child: Text(
                profile.displayName.isEmpty ? '?' : profile.displayName[0],
                style:
                    const TextStyle(fontSize: 28, fontWeight: FontWeight.bold),
              ),
            ),
            const SizedBox(width: 20),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    profile.displayName,
                    style: const TextStyle(
                      fontSize: 26,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    profile.username,
                    style: const TextStyle(
                      color: Colors.white70,
                      fontSize: 15,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
        const SizedBox(height: 18),
        Row(
          children: [
            _StatPill(label: 'Followers', value: formatCount(profile.followers)),
            const SizedBox(width: 10),
            _StatPill(label: 'Following', value: formatCount(profile.following)),
            const SizedBox(width: 10),
            _StatPill(label: 'V-Coins', value: '${profile.vCoins}'),
          ],
        ),
        const SizedBox(height: 20),
        Row(
          children: [
            Expanded(
              child: FilledButton.icon(
                onPressed: () {},
                icon: const Icon(Icons.edit_outlined),
                label: const Text('Edit Profile'),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: OutlinedButton.icon(
                onPressed: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (context) => MessagesScreen(
                      messageRepository: messageRepository,
                    ),
                  ),
                ),
                icon: const Icon(Icons.send_rounded),
                label: const Text('Message'),
              ),
            ),
          ],
        ),
        const SizedBox(height: 22),
        Text(
          'About',
          style: Theme.of(context).textTheme.titleMedium?.copyWith(
                fontWeight: FontWeight.w700,
              ),
        ),
        const SizedBox(height: 8),
        Text(
          profile.bio,
          style: const TextStyle(
            color: Colors.white70,
            height: 1.5,
          ),
        ),
        const SizedBox(height: 26),
        Row(
          children: [
            const Icon(Icons.play_circle_fill_rounded,
                color: Color(0xFF8B5CF6)),
            const SizedBox(width: 8),
            Text(
              '${formatCount(profile.uploadedVideos.length)} uploads',
              style: const TextStyle(fontWeight: FontWeight.w700),
            ),
            const Spacer(),
            const Icon(Icons.monetization_on_outlined,
                color: Color(0xFFE9D5FF)),
            const SizedBox(width: 6),
            Text(
              'V-Coins: ${profile.vCoins}',
              style: const TextStyle(
                color: Color(0xFFE9D5FF),
                fontWeight: FontWeight.w700,
              ),
            ),
          ],
        ),
        const SizedBox(height: 18),
        GridView.builder(
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          padding: EdgeInsets.zero,
          itemCount: profile.uploadedVideos.length,
          gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
            crossAxisCount: 2,
            crossAxisSpacing: 12,
            mainAxisSpacing: 12,
            childAspectRatio: 0.78,
          ),
          itemBuilder: (context, index) {
            final video = profile.uploadedVideos[index];
            return _VideoTile(video: video);
          },
        ),
      ],
    );
  }
}

class _StatPill extends StatelessWidget {
  const _StatPill({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 10),
        decoration: BoxDecoration(
          color: const Color(0xFF171821),
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: Colors.white12),
        ),
        child: Column(
          children: [
            Text(
              value,
              style: const TextStyle(fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 4),
            Text(
              label,
              style: const TextStyle(fontSize: 11, color: Colors.white60),
            ),
          ],
        ),
      ),
    );
  }
}

class _VideoTile extends StatelessWidget {
  const _VideoTile({required this.video});

  final ProfileVideo video;

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(18),
      child: DecoratedBox(
        decoration: const BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [Color(0xFF2B2140), Color(0xFF101117), Color(0xFF09090D)],
          ),
        ),
        child: Stack(
          children: [
            Positioned.fill(
              child: video.thumbnailUrl.isNotEmpty
                  ? Image.network(
                      video.thumbnailUrl,
                      fit: BoxFit.cover,
                      errorBuilder: (context, error, stackTrace) =>
                          const _PlaceholderTile(),
                    )
                  : const _PlaceholderTile(),
            ),
            Positioned(
              left: 10,
              right: 10,
              bottom: 10,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    video.title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 4),
                  Row(
                    children: [
                      const Icon(Icons.visibility_outlined, size: 14),
                      const SizedBox(width: 4),
                      Expanded(
                        child: Text(
                          formatCount(video.views),
                          style: const TextStyle(fontSize: 12),
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 6, vertical: 3),
                        decoration: BoxDecoration(
                          color: Colors.black54,
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Text(
                          video.durationLabel,
                          style: const TextStyle(fontSize: 11),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _PlaceholderTile extends StatelessWidget {
  const _PlaceholderTile();

  @override
  Widget build(BuildContext context) {
    return const DecoratedBox(
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [Color(0xFF2A2638), Color(0xFF101117), Color(0xFF09090D)],
        ),
      ),
      child: Center(
        child: Icon(Icons.play_circle_fill_rounded,
            size: 42, color: Colors.white38),
      ),
    );
  }
}
