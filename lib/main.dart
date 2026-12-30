import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_edge_ai/flutter_edge_ai.dart';
import 'package:flutter_edge_ai_litertlm/flutter_edge_ai_litertlm.dart';
import 'package:shared_preferences/shared_preferences.dart';

const modelUrl =
    'https://huggingface.co/litert-community/Qwen3-0.6B/resolve/main/Qwen3-0.6B.litertlm';

const identitas =
    'Aku Seello, AI buatan Adfaya Fathin Arya Studio, dibuat tanggal 31 Desember 2026.';

// Pertanyaan soal jati diri dijawab langsung, tanpa model.
final tanyaIdentitas = RegExp(
    r'(siapa\s+(sih\s+)?(kamu|km|lu|lo|anda)\b|\b(kamu|km|lu|lo|anda)\s+(ini\s+|itu\s+)?siapa|nama\s*(mu|kamu|km|lu)\b|siapa\s+(yang\s+|yg\s+)?(buat|bikin|membuat|menciptakan|pembuat|pencipta)\s*(kamu|km|mu|lu|seello)|(kamu|km|lu|seello)\s+(di)?(buat|bikin)(an)?\s+(oleh\s+)?(siapa|kapan)|kapan\s+(kamu|km|seello)\s+di(buat|bikin)|who\s+(are|made|created)\s+you)',
    caseSensitive: false);

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await FlutterEdgeAi.initialize(inferenceEngines: [LiteRtLmEngine()]);
  runApp(const SeelloApp());
}

ThemeData tema(Brightness b) => ThemeData(
      colorScheme:
          ColorScheme.fromSeed(seedColor: const Color(0xFF1F7A8C), brightness: b),
    );

// Logo putih diberi alas gelap supaya terlihat di tema terang.
Widget logo(double size) => Container(
      width: size,
      height: size,
      padding: EdgeInsets.all(size * 0.15),
      decoration:
          const BoxDecoration(color: Colors.black, shape: BoxShape.circle),
      child: Image.asset('assets/logo.png'),
    );

class SeelloApp extends StatelessWidget {
  const SeelloApp({super.key});
  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'Seello',
        debugShowCheckedModeBanner: false,
        theme: tema(Brightness.light),
        darkTheme: tema(Brightness.dark),
        themeMode: ThemeMode.system,
        home: const ChatPage(),
      );
}

class ChatPage extends StatefulWidget {
  const ChatPage({super.key});
  @override
  State<ChatPage> createState() => _ChatPageState();
}

class _ChatPageState extends State<ChatPage> {
  final input = TextEditingController();
  // Tiap chat: {"title": String, "messages": [{"u": bool, "t": String}]}
  List<Map<String, dynamic>> chats = [];
  Map<String, dynamic>? current;
  dynamic model, session;
  String status = 'Menyiapkan Seello...';
  bool ready = false, busy = false, failed = false;

  List get messages => current?['messages'] ?? [];

  @override
  void initState() {
    super.initState();
    load();
    setup();
  }

  Future<void> load() async {
    final p = await SharedPreferences.getInstance();
    final raw = p.getString('chats');
    if (raw == null || !mounted) return;
    setState(() => chats = List<Map<String, dynamic>>.from(jsonDecode(raw)));
  }

  Future<void> save() async {
    final p = await SharedPreferences.getInstance();
    await p.setString('chats', jsonEncode(chats));
  }

  Future<void> setup() async {
    setState(() => failed = false);
    try {
      await FlutterEdgeAi.installModel(
        modelType: ModelType.qwen3,
        fileType: ModelFileType.litertlm,
      ).fromNetwork(modelUrl).withProgress((v) {
        if (mounted) setState(() => status = 'Mengunduh model $v%');
      }).install();
      setState(() => status = 'Memuat model...');
      model = await FlutterEdgeAi.getActiveModel(
          maxTokens: 1024, preferredBackend: PreferredBackend.cpu);
      setState(() => ready = true);
    } catch (e) {
      setState(() {
        failed = true;
        status = 'Gagal menyiapkan model: $e';
      });
    }
  }

  Future<void> closeSession() async {
    await session?.close();
    session = null;
  }

  // Buat sesi baru, lalu masukkan lagi 6 pesan terakhir sebagai ingatan.
  Future<void> openSession() async {
    session = await model.createChat(
      modelType: ModelType.qwen3,
      systemInstruction:
          '$identitas Kamu bukan Qwen atau AI lain. Jawab singkat dalam bahasa pengguna. /no_think',
    );
    final old = messages.sublist(0, messages.length - 2);
    for (final m in old.skip(old.length > 6 ? old.length - 6 : 0)) {
      await session.addQueryChunk(Message.text(text: m['t'], isUser: m['u']));
    }
  }

  Future<void> send() async {
    final text = input.text.trim();
    if (text.isEmpty || busy) return;
    if (!ready && !tanyaIdentitas.hasMatch(text)) return;
    input.clear();
    final reply = <String, dynamic>{'u': false, 't': ''};
    setState(() {
      busy = true;
      if (current == null) {
        current = {'title': text, 'messages': []};
        chats.insert(0, current!);
      }
      messages.addAll([
        {'u': true, 't': text},
        reply
      ]);
    });
    if (tanyaIdentitas.hasMatch(text)) {
      await closeSession(); // sesi berikutnya memuat ulang riwayat
      setState(() {
        reply['t'] = identitas;
        busy = false;
      });
      await save();
      return;
    }
    try {
      if (session == null) await openSession();
      await session.addQueryChunk(Message.text(text: text, isUser: true));
      var raw = '';
      await for (final r in session.generateChatResponseAsync()) {
        if (r is TextResponse) {
          raw += r.token;
          setState(() => reply['t'] = raw
              .replaceAll(RegExp(r'<think>[\s\S]*?(</think>|$)'), '')
              .trimLeft());
        }
      }
    } catch (e) {
      setState(() => reply['t'] = 'Gagal menjawab. Coba chat baru. ($e)');
      await closeSession();
    }
    setState(() => busy = false);
    await save();
  }

  Future<void> open(Map<String, dynamic>? chat) async {
    if (busy) return;
    await closeSession();
    setState(() => current = chat);
  }

  @override
  Widget build(BuildContext context) {
    final c = Theme.of(context).colorScheme;
    return Scaffold(
      appBar: AppBar(
          title: Row(mainAxisSize: MainAxisSize.min, children: [
            logo(32),
            const SizedBox(width: 8),
            const Text('Seello'),
          ]),
          actions: [
        IconButton(
            tooltip: 'Chat baru',
            icon: const Icon(Icons.edit_square),
            onPressed: () => open(null)),
      ]),
      drawer: Drawer(
        child: SafeArea(
          child: Column(children: [
            ListTile(
              leading: const Icon(Icons.add),
              title: const Text('Chat baru'),
              onTap: () {
                Navigator.pop(context);
                open(null);
              },
            ),
            const Divider(),
            Expanded(
              child: ListView(children: [
                for (final chat in chats)
                  ListTile(
                    selected: identical(chat, current),
                    title: Text(chat['title'],
                        maxLines: 1, overflow: TextOverflow.ellipsis),
                    onTap: () {
                      Navigator.pop(context);
                      open(chat);
                    },
                    trailing: IconButton(
                      tooltip: 'Hapus',
                      icon: const Icon(Icons.delete_outline),
                      onPressed: () async {
                        if (busy) return;
                        if (identical(chat, current)) await open(null);
                        setState(() => chats.remove(chat));
                        await save();
                      },
                    ),
                  ),
              ]),
            ),
          ]),
        ),
      ),
      body: SafeArea(
        child: Column(children: [
          Expanded(
            child: messages.isEmpty
                ? Center(
                    child: SingleChildScrollView(
                        child: Column(children: [
                    logo(96),
                    const SizedBox(height: 16),
                    const Text('Halo, aku Seello.\nMau ngobrol apa?',
                        textAlign: TextAlign.center,
                        style: TextStyle(fontSize: 24, fontFamily: 'serif')),
                  ])))
                : ListView.builder(
                    reverse: true,
                    padding: const EdgeInsets.all(16),
                    itemCount: messages.length,
                    itemBuilder: (_, i) {
                      final m = messages[messages.length - 1 - i];
                      final me = m['u'] as bool;
                      return Align(
                        alignment:
                            me ? Alignment.centerRight : Alignment.centerLeft,
                        child: Container(
                          margin: const EdgeInsets.only(bottom: 16),
                          padding: me ? const EdgeInsets.all(12) : null,
                          decoration: me
                              ? BoxDecoration(
                                  color: c.surfaceContainerHighest,
                                  borderRadius: BorderRadius.circular(16))
                              : null,
                          child: SelectableText(
                              m['t'].isEmpty ? '...' : m['t'],
                              style: const TextStyle(fontSize: 16, height: 1.5)),
                        ),
                      );
                    }),
          ),
          if (!ready)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: Column(children: [
                Text(status, maxLines: 4, overflow: TextOverflow.ellipsis),
                if (failed)
                  TextButton(onPressed: setup, child: const Text('Coba lagi')),
              ]),
            ),
          Padding(
            padding: const EdgeInsets.all(12),
            child: TextField(
              controller: input,
              minLines: 1,
              maxLines: 5,
              decoration: InputDecoration(
                hintText: 'Tulis pesan ke Seello',
                border:
                    OutlineInputBorder(borderRadius: BorderRadius.circular(24)),
                suffixIcon: IconButton(
                    tooltip: 'Kirim',
                    icon: const Icon(Icons.arrow_upward),
                    onPressed: busy ? null : send),
              ),
            ),
          ),
        ]),
      ),
    );
  }
}
