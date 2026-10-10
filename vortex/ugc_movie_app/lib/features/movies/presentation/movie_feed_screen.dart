import 'dart:async';

import 'package:flutter/material.dart';
import 'package:video_player/video_player.dart';

import '../../../core/utils/count_formatter.dart';
import '../../messaging/data/message_repository.dart';
import '../../messaging/presentation/messages_screen.dart';
import '../../profile/data/follow_repository.dart';
import '../../profile/data/profile_repository.dart';
import '../../profile/presentation/user_profile_screen.dart';
import '../data/movie_repository.dart';
import '../domain/movie_entity.dart';
import 'widgets/reel_video_player.dart';

class MovieFeedScreen extends StatefulWidget {
  const MovieFeedScreen({
    required this.movieRepository,
    required this.messageRepository,
    required this.followRepository,
    required this.profileRepository,
    super.key,
  });

  final MovieRepository movieRepository;
  final MessageRepository messageRepository;
  final FollowRepository followRepository;
  final UserProfileRepository profileRepository;

  @override
  State<MovieFeedScreen> createState() => _MovieFeedScreenState();
}

class _MovieFeedScreenState extends State<MovieFeedScreen>
    with WidgetsBindingObserver {
  final Set<String> _likedMovieIds = {};
  final Set<String> _followedCreatorIds = {};
  final Set<String> _pendingFollowCreatorIds = {};
  List<MovieEntity> _movies = const [];
  VideoPlayerController? _activeController;
  int _activeIndex = 0;
  int _activationId = 0;
  bool _isLoading = true;
  bool _isFollowStateLoading = true;
  bool _isAppResumed = true;
  bool _resumePlaybackOnForeground = false;
  String? _loadError;
  String? _playbackError;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    unawaited(_loadFollowedCreators());
    unawaited(_loadMovies());
  }

  Future<void> _loadFollowedCreators() async {
    try {
      final followedCreatorIds =
          await widget.followRepository.fetchFollowedCreatorIds();
      if (!mounted) return;
      setState(() {
        _followedCreatorIds
          ..clear()
          ..addAll(followedCreatorIds);
        _isFollowStateLoading = false;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() => _isFollowStateLoading = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Could not load followed creators: $error')),
      );
    }
  }

  @override
  void didUpdateWidget(covariant MovieFeedScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.movieRepository != widget.movieRepository) {
      unawaited(_loadMovies());
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    final wasAppResumed = _isAppResumed;
    _isAppResumed = state == AppLifecycleState.resumed;
    final controller = _activeController;
    if (controller == null || !controller.value.isInitialized) return;
    if (!_isAppResumed && wasAppResumed) {
      _resumePlaybackOnForeground = controller.value.isPlaying;
      unawaited(_changePlayback(controller, false));
    } else if (_isAppResumed && !wasAppResumed) {
      final shouldResume = _resumePlaybackOnForeground;
      _resumePlaybackOnForeground = false;
      if (shouldResume) unawaited(_changePlayback(controller, true));
    }
  }

  Future<void> _loadMovies() async {
    setState(() {
      _isLoading = true;
      _loadError = null;
    });
    try {
      await _releaseActiveController();
      if (!mounted) return;
      final movies = await widget.movieRepository.fetchMovies();
      if (!mounted) return;
      setState(() {
        _movies = movies;
        _activeIndex = 0;
        _isLoading = false;
      });
      if (movies.isNotEmpty) {
        await _activateMovie(0);
      } else {
        await _releaseActiveController();
      }
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _isLoading = false;
        _loadError = 'Could not load movies: $error';
      });
    }
  }

  Future<void> _activateMovie(int index) async {
    if (index < 0 || index >= _movies.length) return;
    final activationId = ++_activationId;
    final oldController = _activeController;
    _activeController = null;
    if (mounted) {
      setState(() {
        _activeIndex = index;
        _playbackError = null;
      });
    }
    if (oldController != null) {
      await oldController.dispose();
    }
    if (!mounted || activationId != _activationId) return;

    final movie = _movies[index];
    final controller = _createController(movie.videoUrl);
    _activeController = controller;
    try {
      await controller.initialize();
      if (!mounted || activationId != _activationId) {
        if (identical(_activeController, controller)) {
          _activeController = null;
        }
        await controller.dispose();
        return;
      }
      await controller.setLooping(true);
      if (_isAppResumed) {
        _resumePlaybackOnForeground = false;
        await controller.play();
      } else {
        _resumePlaybackOnForeground = true;
      }
      if (mounted && activationId == _activationId) {
        setState(() {});
      }
    } catch (error) {
      if (identical(_activeController, controller)) {
        _activeController = null;
      }
      await controller.dispose();
      if (!mounted || activationId != _activationId) return;
      setState(() => _playbackError = 'Unable to play this movie: $error');
    }
  }

  VideoPlayerController _createController(String videoUrl) {
    final uri = Uri.tryParse(videoUrl);
    if (uri != null &&
        (uri.scheme == 'http' || uri.scheme == 'https') &&
        uri.host.isNotEmpty) {
      return VideoPlayerController.networkUrl(uri);
    }
    return VideoPlayerController.asset(videoUrl);
  }

  Future<void> _releaseActiveController() async {
    ++_activationId;
    final controller = _activeController;
    _activeController = null;
    if (controller != null) {
      await controller.dispose();
    }
  }

  Future<void> _togglePlayback() async {
    final controller = _activeController;
    if (controller == null || !controller.value.isInitialized) return;
    await _changePlayback(controller, !controller.value.isPlaying);
  }

  Future<void> _changePlayback(
    VideoPlayerController controller,
    bool shouldPlay,
  ) async {
    if (!identical(controller, _activeController)) return;
    try {
      if (shouldPlay && _isAppResumed) {
        await controller.play();
      } else {
        await controller.pause();
      }
    } catch (error) {
      if (mounted && identical(controller, _activeController)) {
        setState(() => _playbackError = 'Playback control failed: $error');
      }
    }
  }

  void _toggleLike(MovieEntity movie) {
    setState(() {
      if (!_likedMovieIds.add(movie.id)) _likedMovieIds.remove(movie.id);
    });
  }

  Future<void> _toggleFollow(MovieEntity movie) async {
    final creatorId = movie.creatorId.trim();
    if (creatorId.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
            content:
                Text('Could not follow this creator: missing creator ID.')),
      );
      return;
    }
    if (_isFollowStateLoading || _pendingFollowCreatorIds.contains(creatorId)) {
      return;
    }
    final shouldFollow = !_followedCreatorIds.contains(creatorId);
    setState(() {
      if (shouldFollow) {
        _followedCreatorIds.add(creatorId);
      } else {
        _followedCreatorIds.remove(creatorId);
      }
      _pendingFollowCreatorIds.add(creatorId);
    });
    try {
      await widget.followRepository.setFollowing(creatorId, shouldFollow);
      if (mounted) {
        setState(() => _pendingFollowCreatorIds.remove(creatorId));
      }
    } catch (error) {
      if (!mounted) return;
      setState(() {
        if (shouldFollow) {
          _followedCreatorIds.remove(creatorId);
        } else {
          _followedCreatorIds.add(creatorId);
        }
        _pendingFollowCreatorIds.remove(creatorId);
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Could not update follow: $error')),
      );
    }
  }

  void _openProfile() {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (context) => UserProfileScreen(
          profileRepository: widget.profileRepository,
          messageRepository: widget.messageRepository,
        ),
      ),
    );
  }

  void _openMessages() {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (context) => MessagesScreen(
          messageRepository: widget.messageRepository,
        ),
      ),
    );
  }

  void _showCommentSheet(MovieEntity movie) {
    final comments = [
      'This shot is cinematic af.',
      'That lighting is unreal.',
      'Might need a replay for the sound design.',
      'The edit pacing is perfect.',
    ];

    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: const Color(0xFF12131A),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
      ),
      builder: (context) => SizedBox(
        height: 360,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(18, 18, 18, 24),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Center(
                child: SizedBox(
                  width: 42,
                  height: 4,
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      color: Colors.white24,
                      borderRadius: BorderRadius.all(Radius.circular(8)),
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 18),
              Text(
                '${formatCount(movie.commentCount)} comments',
                style: const TextStyle(
                  fontSize: 22,
                  fontWeight: FontWeight.w800,
                ),
              ),
              const SizedBox(height: 18),
              Expanded(
                child: ListView.separated(
                  itemCount: comments.length,
                  separatorBuilder: (_, __) => const Divider(height: 1),
                  itemBuilder: (context, index) => ListTile(
                    leading: CircleAvatar(
                      radius: 18,
                      backgroundColor: const Color(0xFF8B5CF6),
                      child: Text('U${index + 1}'),
                    ),
                    title: Text(comments[index]),
                    subtitle: Text('2${index + 1}h ago'),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _showShareSheet(MovieEntity movie) {
    final options = [
      'Send to a friend',
      'Copy link',
      'Download poster',
    ];

    showModalBottomSheet<void>(
      context: context,
      backgroundColor: const Color(0xFF12131A),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
      ),
      builder: (context) => Padding(
        padding: const EdgeInsets.fromLTRB(20, 18, 20, 32),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Share this V-Movie',
              style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 14),
            ...options.map(
              (option) => ListTile(
                leading: const Icon(Icons.ios_share_rounded),
                title: Text(option),
                onTap: () {
                  Navigator.of(context).pop();
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(
                        content: Text('Shared “${movie.title}” via $option')),
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }

  void _showTipSheet(MovieEntity movie) {
    final amounts = [25, 50, 100, 250];
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: const Color(0xFF12131A),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
      ),
      builder: (context) => Padding(
        padding: const EdgeInsets.fromLTRB(20, 18, 20, 30),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Tip creator',
              style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 10,
              runSpacing: 10,
              children: amounts
                  .map(
                    (amount) => ChoiceChip(
                      label: Text('V $amount'),
                      selected: false,
                      onSelected: (_) {
                        Navigator.of(context).pop();
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content: Text(
                                'Tip sent: V $amount to ${movie.creatorName}'),
                          ),
                        );
                      },
                    ),
                  )
                  .toList(),
            ),
          ],
        ),
      ),
    );
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    final controller = _activeController;
    _activeController = null;
    if (controller != null) unawaited(controller.dispose());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        bottom: false,
        child: _buildBody(),
      ),
    );
  }

  Widget _buildBody() {
    if (_isLoading) {
      return const Center(child: CircularProgressIndicator());
    }
    if (_loadError != null) {
      return _StatusView(
        message: _loadError!,
        buttonLabel: 'Try again',
        onPressed: () => unawaited(_loadMovies()),
      );
    }
    if (_movies.isEmpty) {
      return _StatusView(
        message: 'No movies yet. Check back soon.',
        buttonLabel: 'Refresh',
        onPressed: () => unawaited(_loadMovies()),
      );
    }

    return Stack(
      children: [
        PageView.builder(
          itemCount: _movies.length,
          scrollDirection: Axis.vertical,
          physics: const PageScrollPhysics(),
          onPageChanged: (index) => unawaited(_activateMovie(index)),
          itemBuilder: (context, index) {
            final movie = _movies[index];
            final isActive = index == _activeIndex;
            return _MovieReelPage(
              movie: movie,
              controller: isActive ? _activeController : null,
              playbackError: isActive ? _playbackError : null,
              isLiked: _likedMovieIds.contains(movie.id),
              isFollowing: _followedCreatorIds.contains(movie.creatorId),
              isFollowPending: _isFollowStateLoading ||
                  _pendingFollowCreatorIds.contains(movie.creatorId),
              onVideoTap: () => unawaited(_togglePlayback()),
              onLike: () => _toggleLike(movie),
              onComment: () => _showCommentSheet(movie),
              onShare: () => _showShareSheet(movie),
              onTip: () => _showTipSheet(movie),
              onFollow: () => _toggleFollow(movie),
            );
          },
        ),
        Positioned(
          top: 12,
          left: 18,
          right: 12,
          child: Row(
            children: [
              const Text(
                'V-MOVIE',
                style: TextStyle(
                  fontSize: 19,
                  fontWeight: FontWeight.w800,
                  letterSpacing: 1.6,
                  shadows: [Shadow(color: Colors.black87, blurRadius: 10)],
                ),
              ),
              const Spacer(),
              IconButton(
                tooltip: 'Profile',
                onPressed: _openProfile,
                icon: const CircleAvatar(
                  radius: 16,
                  backgroundColor: Color(0xFF8B5CF6),
                  child: Text('A', style: TextStyle(fontSize: 12)),
                ),
              ),
              IconButton(
                tooltip: 'Messages',
                onPressed: _openMessages,
                icon: const Icon(Icons.chat_bubble_outline_rounded),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _MovieReelPage extends StatelessWidget {
  const _MovieReelPage({
    required this.movie,
    required this.controller,
    required this.playbackError,
    required this.isLiked,
    required this.isFollowing,
    required this.isFollowPending,
    required this.onVideoTap,
    required this.onLike,
    required this.onComment,
    required this.onShare,
    required this.onTip,
    required this.onFollow,
  });

  final MovieEntity movie;
  final VideoPlayerController? controller;
  final String? playbackError;
  final bool isLiked;
  final bool isFollowing;
  final bool isFollowPending;
  final VoidCallback onVideoTap;
  final VoidCallback onLike;
  final VoidCallback onComment;
  final VoidCallback onShare;
  final VoidCallback onTip;
  final VoidCallback onFollow;

  @override
  Widget build(BuildContext context) {
    final bottomInset = MediaQuery.paddingOf(context).bottom;
    return Stack(
      fit: StackFit.expand,
      children: [
        ReelVideoPlayer(
          controller: controller,
          thumbnailUrl: movie.thumbnailUrl,
          onTap: onVideoTap,
        ),
        const DecoratedBox(
          decoration: BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              stops: [0, 0.38, 1],
              colors: [
                Color(0x66000000),
                Colors.transparent,
                Color(0xDD000000)
              ],
            ),
          ),
        ),
        if (playbackError != null)
          Align(
            alignment: Alignment.center,
            child: Padding(
              padding: const EdgeInsets.all(28),
              child: Text(
                playbackError!,
                textAlign: TextAlign.center,
                style: const TextStyle(color: Colors.white),
              ),
            ),
          ),
        Positioned(
          left: 18,
          right: 82,
          bottom: 24 + bottomInset,
          child: _MovieDetails(
            movie: movie,
            isFollowing: isFollowing,
            isFollowPending: isFollowPending,
            onFollow: onFollow,
          ),
        ),
        Positioned(
          right: 12,
          bottom: 28 + bottomInset,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              _ReelAction(
                icon: isLiked ? Icons.favorite : Icons.favorite_border,
                label: formatCount(movie.likeCount + (isLiked ? 1 : 0)),
                color: isLiked ? const Color(0xFFFF4D78) : Colors.white,
                onTap: onLike,
              ),
              const SizedBox(height: 20),
              _ReelAction(
                icon: Icons.mode_comment_outlined,
                label: formatCount(movie.commentCount),
                onTap: onComment,
              ),
              const SizedBox(height: 20),
              _ReelAction(
                icon: Icons.send_outlined,
                label: 'Share',
                onTap: onShare,
              ),
              const SizedBox(height: 20),
              _ReelAction(
                icon: Icons.volunteer_activism_rounded,
                label: 'Tip',
                color: const Color(0xFFF9A8D4),
                onTap: onTip,
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _MovieDetails extends StatelessWidget {
  const _MovieDetails({
    required this.movie,
    required this.isFollowing,
    required this.isFollowPending,
    required this.onFollow,
  });

  final MovieEntity movie;
  final bool isFollowing;
  final bool isFollowPending;
  final VoidCallback onFollow;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Row(
          children: [
            CircleAvatar(
              radius: 19,
              backgroundColor: const Color(0xFF8B5CF6),
              child: Text(
                movie.creatorName.isEmpty ? '?' : movie.creatorName[0],
                style: const TextStyle(fontWeight: FontWeight.bold),
              ),
            ),
            const SizedBox(width: 10),
            Flexible(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    movie.creatorName,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                  Text(
                    movie.creatorHandle,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(color: Colors.white70, fontSize: 12),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            OutlinedButton(
              onPressed: isFollowPending ? null : onFollow,
              style: OutlinedButton.styleFrom(
                foregroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(horizontal: 12),
                minimumSize: const Size(0, 34),
                side: BorderSide(
                    color: isFollowing ? Colors.white54 : Colors.white),
              ),
              child: isFollowPending
                  ? const SizedBox(
                      width: 16,
                      height: 16,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : Text(isFollowing ? 'Following' : 'Follow'),
            ),
          ],
        ),
        const SizedBox(height: 12),
        Text(
          movie.title,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: const TextStyle(fontSize: 17, fontWeight: FontWeight.bold),
        ),
        const SizedBox(height: 4),
        Text(
          movie.caption,
          maxLines: 3,
          overflow: TextOverflow.ellipsis,
          style: const TextStyle(height: 1.35),
        ),
      ],
    );
  }
}

class _ReelAction extends StatelessWidget {
  const _ReelAction({
    required this.icon,
    required this.label,
    required this.onTap,
    this.color = Colors.white,
  });

  final IconData icon;
  final String label;
  final VoidCallback? onTap;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return InkResponse(
      onTap: onTap,
      radius: 32,
      child: Column(
        children: [
          Icon(icon, size: 30, color: color),
          const SizedBox(height: 5),
          Text(label,
              style: const TextStyle(
                  fontSize: 12,
                  shadows: [Shadow(color: Colors.black, blurRadius: 5)])),
        ],
      ),
    );
  }
}

class _StatusView extends StatelessWidget {
  const _StatusView({
    required this.message,
    required this.buttonLabel,
    required this.onPressed,
  });

  final String message;
  final String buttonLabel;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(message, textAlign: TextAlign.center),
            const SizedBox(height: 16),
            FilledButton(onPressed: onPressed, child: Text(buttonLabel)),
          ],
        ),
      ),
    );
  }
}
