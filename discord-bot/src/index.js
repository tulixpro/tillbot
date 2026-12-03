require("dotenv").config();
const { Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder, PermissionFlagsBits, ChannelType, EmbedBuilder } = require("discord.js");
for (const key of ["DISCORD_TOKEN", "DISCORD_CLIENT_ID", "GROQ_API_KEY"]) {
  if (!process.env[key]) { console.error("Missing required environment variable:", key); process.exit(1); }
}
const DEFAULT_MODELS = [
  { name: "GPT OSS 120B", value: "openai/gpt-oss-120b" },
  { name: "GPT OSS 20B", value: "openai/gpt-oss-20b" },
  { name: "Qwen 3.8 27B", value: "qwen/qwen3.8-27b" }
];
const configured = (process.env.GROQ_ALLOWED_MODELS || "").split(",").map(x => x.trim()).filter(Boolean);
const allowed = new Set(configured.length ? configured : DEFAULT_MODELS.map(x => x.value));
const MODELS = DEFAULT_MODELS.filter(x => allowed.has(x.value));
if (!MODELS.length) throw new Error("No supported model is allowed.");
// Message-content intent is required for duplicate/spam detection. Enable it in the Discord Developer Portal.
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent] });
const spamHistory = new Map();
const invitePattern = /(?:discord\\.gg\\/|discord(?:app)?\\.com\\/invite\\/)[a-z0-9-]+/i;
function isStaff(member) {
  return member?.permissions?.has(PermissionFlagsBits.ManageMessages) || member?.permissions?.has(PermissionFlagsBits.Administrator);
}
async function inspectSpam(message) {
  if (!message.guild || message.author.bot || !message.member || isStaff(message.member)) return;
  const now=Date.now(), key=message.guild.id+":"+message.author.id;
  const text=(message.content||"").trim().toLowerCase();
  const recent=(spamHistory.get(key)||[]).filter(item=>now-item.at<12000);
  recent.push({at:now,text});
  spamHistory.set(key,recent);
  // Avoid retaining unbounded history; only short-lived counters and text hashes are kept in memory.
  if (spamHistory.size>5000) for (const [k,v] of spamHistory) if (!v.length || now-v[v.length-1].at>12000) spamHistory.delete(k);
  const same=text.length>=4 ? recent.filter(item=>item.text===text).length : 0;
  const burst=recent.length;
  const tooManyMentions=message.mentions.users.size+message.mentions.roles.size>5;
  const invite=invitePattern.test(message.content||"");
  let reason=null;
  if (invite) reason="unerlaubter Discord-Invite";
  else if (tooManyMentions) reason="übermäßige Erwähnungen";
  else if (same>=4) reason="wiederholte Nachrichten";
  else if (burst>=8) reason="Nachrichtenflut";
  if (!reason) return;
  try { if (message.deletable) await message.delete(); } catch {}
  try {
    if (message.member.moderatable) await message.member.timeout(5*60*1000,"TILLBOT Anti-Spam: "+reason);
  } catch (error) { console.error("Anti-spam timeout failed:",error.message); }
  const logId=process.env.MOD_LOG_CHANNEL_ID;
  if (logId) {
    const log=await client.channels.fetch(logId).catch(()=>null);
    if (log?.isTextBased()) await log.send({
      content:"🛡️ **TILLBOT Anti-Spam**\nMitglied: "+message.author.tag+" ("+message.author.id+")\nGrund: "+reason+"\nAktion: Nachricht entfernt; Timeout versucht.",
      allowedMentions:{parse:[]}
    }).catch(()=>{});
  }
}
client.on("messageCreate", message => { inspectSpam(message).catch(error=>console.error("Anti-spam check failed:",error.message)); });
const selectedModels = new Map(), requestTimes = new Map();
const commands = [
  new SlashCommandBuilder().setName("ask").setDescription("Stelle TILLBOT eine Frage")
    .addStringOption(o => o.setName("frage").setDescription("Deine Nachricht").setRequired(true).setMaxLength(4000))
    .addStringOption(o => o.setName("modell").setDescription("Modell für diese Anfrage").setRequired(false).addChoices(...MODELS)),
  new SlashCommandBuilder().setName("model").setDescription("Wähle dein TILLBOT-Modell")
    .addStringOption(o => o.setName("modell").setDescription("KI-Modell").setRequired(true).addChoices(...MODELS)),
  new SlashCommandBuilder().setName("report").setDescription("Melde einen Fehler oder eröffne ein Support-Ticket")
    .addStringOption(o => o.setName("titel").setDescription("Kurzer Problemtitel").setRequired(true).setMaxLength(100))
    .addStringOption(o => o.setName("beschreibung").setDescription("Was ist passiert? Keine Passwörter oder privaten Daten.").setRequired(true).setMaxLength(1500)),
  new SlashCommandBuilder().setName("status").setDescription("Prüft den öffentlichen TILLBOT-Status"),
  new SlashCommandBuilder().setName("help").setDescription("Zeigt die TILLBOT-Bot-Befehle"),
  new SlashCommandBuilder().setName("announce").setDescription("Sendet eine TILLBOT-Ankündigung (nur Admins)")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption(o => o.setName("nachricht").setDescription("Ankündigungstext").setRequired(true).setMaxLength(1500)),

  new SlashCommandBuilder().setName("ping").setDescription("Zeigt die Bot-Latenz"),
  new SlashCommandBuilder().setName("coinflip").setDescription("Wirft eine virtuelle Münze"),
  new SlashCommandBuilder().setName("roll").setDescription("Würfelt eine Zahl")
    .addIntegerOption(o => o.setName("min").setDescription("Kleinste Zahl").setRequired(false).setMinValue(1).setMaxValue(1000000))
    .addIntegerOption(o => o.setName("max").setDescription("Größte Zahl").setRequired(false).setMinValue(1).setMaxValue(1000000)),
  new SlashCommandBuilder().setName("eightball").setDescription("Frage die magische 8-Ball-Kugel")
    .addStringOption(o => o.setName("frage").setDescription("Deine Frage").setRequired(true).setMaxLength(300)),
  new SlashCommandBuilder().setName("serverinfo").setDescription("Zeigt Infos über diesen Server"),
  new SlashCommandBuilder().setName("userinfo").setDescription("Zeigt Infos über ein Mitglied")
    .addUserOption(o => o.setName("mitglied").setDescription("Mitglied (optional)").setRequired(false)),
  new SlashCommandBuilder().setName("avatar").setDescription("Zeigt den Avatar eines Mitglieds")
    .addUserOption(o => o.setName("mitglied").setDescription("Mitglied (optional)").setRequired(false)),
  new SlashCommandBuilder().setName("poll").setDescription("Erstellt eine Ja/Nein-Umfrage")
    .addStringOption(o => o.setName("frage").setDescription("Umfragefrage").setRequired(true).setMaxLength(250)),
  new SlashCommandBuilder().setName("suggest").setDescription("Schlägt dem Team eine Idee vor")
    .addStringOption(o => o.setName("idee").setDescription("Deine Idee").setRequired(true).setMaxLength(1000)),
  new SlashCommandBuilder().setName("close").setDescription("Schließt ein Support-Ticket (im Ticket-Thread)"),
  new SlashCommandBuilder().setName("add").setDescription("Fügt ein Mitglied zu einem privaten Ticket hinzu")
    .addUserOption(o => o.setName("mitglied").setDescription("Mitglied hinzufügen").setRequired(true)),
  new SlashCommandBuilder().setName("timeout").setDescription("Gibt einem Mitglied eine Auszeit (Moderation)")
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption(o => o.setName("mitglied").setDescription("Mitglied").setRequired(true))
    .addIntegerOption(o => o.setName("minuten").setDescription("Dauer in Minuten (1–10080)").setRequired(true).setMinValue(1).setMaxValue(10080))
    .addStringOption(o => o.setName("grund").setDescription("Grund (optional)").setRequired(false).setMaxLength(300)),
  new SlashCommandBuilder().setName("clear").setDescription("Löscht bis zu 50 aktuelle Nachrichten")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addIntegerOption(o => o.setName("anzahl").setDescription("Anzahl (2–50)").setRequired(true).setMinValue(2).setMaxValue(50))
];
function limited(id) {
  const now = Date.now(), recent = (requestTimes.get(id) || []).filter(t => now - t < 60000);
  if (recent.length >= 5) return true;
  recent.push(now); requestTimes.set(id, recent); return false;
}
function chunks(value, max = 1900) {
  const result = []; let rest = String(value || "").trim();
  while (rest.length > max) {
    let cut = rest.lastIndexOf("\n", max);
    if (cut < max * 0.55) cut = rest.lastIndexOf(" ", max);
    if (cut < max * 0.55) cut = max;
    result.push(rest.slice(0, cut)); rest = rest.slice(cut).trim();
  }
  if (rest) result.push(rest);
  return result.length ? result : ["TILLBOT hat eine leere Antwort zurückgegeben."];
}
async function askGroq(prompt, model) {
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST", signal: AbortSignal.timeout(45000),
    headers: { Authorization: "Bearer " + process.env.GROQ_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ model, max_completion_tokens: 1200, temperature: 0.6,
      messages: [
        { role: "system", content: "Du bist TILLBOT, ein hilfreicher deutschsprachiger KI-Assistent. Antworte freundlich, klar und sachlich. Behaupte keine Aktionen, die du nicht ausgeführt hast. Frage niemals nach Passwörtern oder API-Schlüsseln. Gib keine gefährlichen Anleitungen. Bei Problemen mit TILLBOT verweise auf /report." },
        { role: "user", content: prompt }
      ]
    })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error?.message || "Groq HTTP " + response.status);
  return data.choices?.[0]?.message?.content || "Ich konnte gerade keine Antwort erzeugen.";
}
async function askCommand(interaction) {
  if (limited(interaction.user.id)) return interaction.reply({ content: "Du hast gerade viele Anfragen gesendet. Bitte warte eine Minute.", ephemeral: true });
  const model = interaction.options.getString("modell") || selectedModels.get(interaction.user.id) || MODELS[0].value;
  await interaction.deferReply({ ephemeral: true });
  try {
    const output = chunks(await askGroq(interaction.options.getString("frage", true), model));
    await interaction.editReply(output.shift());
    for (const part of output) await interaction.followUp({ content: part, ephemeral: true });
  } catch (error) {
    console.error("AI request failed:", error.message);
    await interaction.editReply("TILLBOT kann den KI-Dienst gerade nicht erreichen. Bitte später erneut versuchen oder /report nutzen.");
  }
}
async function reportCommand(interaction) {
  const channelId = process.env.SUPPORT_CHANNEL_ID;
  if (!channelId) return interaction.reply({ content: "Der Support ist noch nicht eingerichtet. Bitte informiere das Server-Team.", ephemeral: true });
  await interaction.deferReply({ ephemeral: true });
  try {
    const parent = await client.channels.fetch(channelId);
    if (!parent || !parent.isTextBased() || parent.isDMBased()) return interaction.editReply("Der konfigurierte Support-Kanal ist ungültig.");
    const title = interaction.options.getString("titel", true).replace(/[\\/@#:]/g, "").slice(0, 80);
    const thread = await parent.threads.create({ name: ("ticket-" + title).slice(0, 100), type: ChannelType.PrivateThread,
      invitable: false, autoArchiveDuration: 1440, reason: "TILLBOT support ticket" });
    await thread.members.add(interaction.user.id);
    const roleId = process.env.SUPPORT_ROLE_ID;
    let staffMention = "";
    if (roleId && interaction.guild) {
      const role = await interaction.guild.roles.fetch(roleId).catch(() => null);
      if (role) staffMention = role.toString() + " ";
    }
    const staffIds = (process.env.SUPPORT_USER_IDS || "").split(",").map(value => value.trim()).filter(Boolean);
    for (const staffId of staffIds) await thread.members.add(staffId).catch(() => {});
    await thread.send({ content: staffMention + "**Neues TILLBOT-Support-Ticket**\n**Von:** " + interaction.user.toString() +
      "\n**Problem:** " + interaction.options.getString("beschreibung", true) +
      "\n\nBitte keine Passwörter, API-Schlüssel oder privaten Daten posten.",
      allowedMentions: { users: [interaction.user.id], roles: roleId ? [roleId] : [] } });
    await interaction.editReply("Dein privates Support-Ticket wurde erstellt: " + thread.toString());
  } catch (error) {
    console.error("Ticket creation failed:", error.message);
    await interaction.editReply("Das Ticket konnte nicht erstellt werden. Prüfe die Bot-Rechte im Support-Kanal.");
  }
}
async function statusCommand(interaction) {
  await interaction.deferReply({ ephemeral: true });
  try {
    const base = (process.env.TILLBOT_API_URL || "https://tillbot.onrender.com").replace(/\/$/, "");
    const response = await fetch(base + "/api/status", { signal: AbortSignal.timeout(8000) });
    const data = await response.json();
    await interaction.editReply(response.ok && data.online
      ? "🟢 TILLBOT-Backend ist erreichbar (" + (data.name || "online") + ")."
      : "🟠 Backend antwortet, meldet aber keinen Online-Status (HTTP " + response.status + ").");
  } catch { await interaction.editReply("🔴 TILLBOT-Backend ist momentan nicht erreichbar."); }
}

function memberColor(interaction) {
  return interaction.guild?.members.me?.displayColor || 0x5865f2;
}
async function handleExtraCommand(interaction) {
  const name = interaction.commandName;
  if (name === "ping") return interaction.reply({ content: "🏓 Pong! Gateway: " + Math.round(client.ws.ping) + " ms.", ephemeral: true });
  if (name === "coinflip") return interaction.reply("🪙 Ergebnis: **" + (Math.random() < 0.5 ? "Kopf" : "Zahl") + "**!");
  if (name === "roll") {
    const min = interaction.options.getInteger("min") ?? 1, max = interaction.options.getInteger("max") ?? 100;
    if (max < min) return interaction.reply({ content: "Die maximale Zahl muss mindestens so groß wie die minimale Zahl sein.", ephemeral: true });
    return interaction.reply("🎲 Du hast **" + (Math.floor(Math.random() * (max - min + 1)) + min) + "** gewürfelt.");
  }
  if (name === "eightball") {
    const answers = ["Ja, definitiv!", "Sieht gut aus.", "Darauf kannst du zählen.", "Vielleicht.", "Frag später noch einmal.", "Eher nicht.", "Meine Antwort ist nein.", "Das ist gerade schwer zu sagen."];
    return interaction.reply("🎱 " + answers[Math.floor(Math.random() * answers.length)]);
  }
  if (name === "serverinfo") {
    const g = interaction.guild;
    if (!g) return interaction.reply({ content: "Dieser Befehl funktioniert nur auf einem Server.", ephemeral: true });
    const owner = await g.fetchOwner().catch(() => null);
    const embed = new EmbedBuilder().setColor(memberColor(interaction)).setTitle("📊 " + g.name)
      .addFields(
        { name: "Mitglieder", value: String(g.memberCount), inline: true },
        { name: "Erstellt", value: "<t:" + Math.floor(g.createdTimestamp / 1000) + ":D>", inline: true },
        { name: "Besitzer", value: owner ? owner.user.tag : "Unbekannt", inline: true },
        { name: "Kanäle", value: String(g.channels.cache.size), inline: true },
        { name: "Rollen", value: String(g.roles.cache.size), inline: true }
      );
    if (g.iconURL({ size: 256 })) embed.setThumbnail(g.iconURL({ size: 256 }));
    return interaction.reply({ embeds: [embed] });
  }
  if (name === "userinfo") {
    const user = interaction.options.getUser("mitglied") || interaction.user;
    const member = await interaction.guild.members.fetch(user.id).catch(() => null);
    const embed = new EmbedBuilder().setColor(memberColor(interaction)).setTitle("👤 " + user.tag)
      .setThumbnail(user.displayAvatarURL({ size: 256 }))
      .addFields(
        { name: "User-ID", value: user.id },
        { name: "Account erstellt", value: "<t:" + Math.floor(user.createdTimestamp / 1000) + ":D>", inline: true },
        { name: "Serverbeitritt", value: member?.joinedTimestamp ? "<t:" + Math.floor(member.joinedTimestamp / 1000) + ":D>" : "Unbekannt", inline: true }
      );
    return interaction.reply({ embeds: [embed], ephemeral: true });
  }
  if (name === "avatar") {
    const user = interaction.options.getUser("mitglied") || interaction.user;
    return interaction.reply({ content: user.displayAvatarURL({ size: 1024 }), ephemeral: true });
  }
  if (name === "poll") {
    const question = interaction.options.getString("frage", true);
    const message = await interaction.reply({ content: "📊 **" + question + "**\n👍 Ja · 👎 Nein", fetchReply: true });
    await message.react("👍"); await message.react("👎");
    return;
  }
  if (name === "suggest") {
    const channelId = process.env.SUGGESTION_CHANNEL_ID;
    if (!channelId) return interaction.reply({ content: "Der Vorschlagskanal ist noch nicht eingerichtet. Bitte informiere das Server-Team.", ephemeral: true });
    const channel = await client.channels.fetch(channelId).catch(() => null);
    if (!channel?.isTextBased()) return interaction.reply({ content: "Der konfigurierte Vorschlagskanal ist ungültig.", ephemeral: true });
    const idea = interaction.options.getString("idee", true);
    const msg = await channel.send({ content: "💡 **Neuer Vorschlag**\n" + idea + "\n\nEingereicht von " + interaction.user.toString(), allowedMentions: { users: [] } });
    await msg.react("👍"); await msg.react("👎");
    return interaction.reply({ content: "Danke! Dein Vorschlag wurde eingereicht: " + msg.url, ephemeral: true });
  }
  if (name === "close") {
    const channel = interaction.channel;
    if (!channel?.isThread() || channel.type !== ChannelType.PrivateThread)
      return interaction.reply({ content: "Nutze /close direkt im privaten Support-Ticket.", ephemeral: true });
    const canManage = interaction.memberPermissions?.has(PermissionFlagsBits.ManageThreads);
    const isTicketMember = await channel.members.fetch(interaction.user.id).then(() => true).catch(() => false);
    if (!canManage && !isTicketMember) return interaction.reply({ content: "Du bist nicht Mitglied dieses Tickets.", ephemeral: true });
    await interaction.reply({ content: "🔒 Dieses Ticket wird geschlossen." });
    return channel.setArchived(true, "Support-Ticket geschlossen");
  }
  if (name === "add") {
    const channel = interaction.channel;
    if (!channel?.isThread() || channel.type !== ChannelType.PrivateThread)
      return interaction.reply({ content: "Nutze /add direkt im privaten Support-Ticket.", ephemeral: true });
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageThreads))
      return interaction.reply({ content: "Dafür brauchst du die Berechtigung „Threads verwalten“.", ephemeral: true });
    const user = interaction.options.getUser("mitglied", true);
    await channel.members.add(user.id);
    return interaction.reply({ content: "✅ " + user.toString() + " wurde zum Ticket hinzugefügt.", allowedMentions: { users: [user.id] } });
  }
  if (name === "timeout") {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ModerateMembers))
      return interaction.reply({ content: "Dafür fehlen dir die Moderationsrechte.", ephemeral: true });
    const user = interaction.options.getUser("mitglied", true);
    const minutes = interaction.options.getInteger("minuten", true);
    const reason = interaction.options.getString("grund") || "Kein Grund angegeben";
    const member = await interaction.guild.members.fetch(user.id).catch(() => null);
    if (!member) return interaction.reply({ content: "Mitglied nicht gefunden.", ephemeral: true });
    if (!member.moderatable) return interaction.reply({ content: "Dieses Mitglied kann ich aufgrund seiner Rollen oder Rechte nicht timeouten.", ephemeral: true });
    await member.timeout(minutes * 60 * 1000, reason);
    return interaction.reply({ content: "⏳ " + user.tag + " erhielt einen Timeout für " + minutes + " Minute(n).", ephemeral: true });
  }
  if (name === "clear") {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages))
      return interaction.reply({ content: "Dafür brauchst du „Nachrichten verwalten“.", ephemeral: true });
    if (!interaction.channel?.bulkDelete) return interaction.reply({ content: "In diesem Kanal kann ich keine Nachrichten gesammelt löschen.", ephemeral: true });
    const count = interaction.options.getInteger("anzahl", true);
    const deleted = await interaction.channel.bulkDelete(count, true);
    return interaction.reply({ content: "🧹 " + deleted.size + " aktuelle Nachrichten gelöscht. Ältere Nachrichten überspringt Discord.", ephemeral: true });
  }
}

client.once("ready", async () => {
  console.log("TILLBOT Discord online as " + client.user.tag);
  const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_TOKEN);
  const body = commands.map(command => command.toJSON());
  const route = process.env.DISCORD_GUILD_ID
    ? Routes.applicationGuildCommands(process.env.DISCORD_CLIENT_ID, process.env.DISCORD_GUILD_ID)
    : Routes.applicationCommands(process.env.DISCORD_CLIENT_ID);
  await rest.put(route, { body });
  console.log("Registered " + body.length + " slash commands.");
});
client.on("interactionCreate", async interaction => {
  if (!interaction.isChatInputCommand()) return;
  try {
    if (interaction.commandName === "ask") return await askCommand(interaction);
    if (interaction.commandName === "model") {
      const model = interaction.options.getString("modell", true);
      selectedModels.set(interaction.user.id, model);
      const label = MODELS.find(item => item.value === model)?.name || model;
      return interaction.reply({ content: "Dein TILLBOT-Modell ist jetzt **" + label + "**.", ephemeral: true });
    }
    if (interaction.commandName === "report") return await reportCommand(interaction);
    if (interaction.commandName === "status") return await statusCommand(interaction);
    if (interaction.commandName === "help") return interaction.reply({ content: "**🤖 TILLBOT – Befehle**\n**KI:** /ask, /model\n**Support:** /report, /close, /add\n**Info:** /help, /ping, /status, /serverinfo, /userinfo, /avatar\n**Spaß:** /coinflip, /roll, /eightball\n**Community:** /poll, /suggest\n**Moderation:** /timeout, /clear\n**Admin:** /announce\nModerations- und Ticket-Verwaltungsbefehle benötigen passende Serverrechte.", ephemeral: true });
    if (["ping","coinflip","roll","eightball","serverinfo","userinfo","avatar","poll","suggest","close","add","timeout","clear"].includes(interaction.commandName)) return await handleExtraCommand(interaction);
    if (interaction.commandName === "announce") {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild))
        return interaction.reply({ content: "Nur Server-Administratoren dürfen Ankündigungen senden.", ephemeral: true });
      const channelId = process.env.ANNOUNCEMENT_CHANNEL_ID;
      if (!channelId) return interaction.reply({ content: "ANNOUNCEMENT_CHANNEL_ID ist noch nicht eingerichtet.", ephemeral: true });
      const channel = await client.channels.fetch(channelId);
      if (!channel?.isTextBased()) return interaction.reply({ content: "Der Ankündigungskanal ist ungültig.", ephemeral: true });
      await channel.send({ content: "📢 **TILLBOT-Ankündigung**\n" + interaction.options.getString("nachricht", true), allowedMentions: { parse: [] } });
      return interaction.reply({ content: "Die Ankündigung wurde gesendet.", ephemeral: true });
    }
  } catch (error) {
    console.error("Command failed:", interaction.commandName, error.message);
    const message = "Bei diesem Befehl ist ein Fehler aufgetreten. Bitte versuche es später erneut.";
    if (interaction.deferred || interaction.replied) await interaction.followUp({ content: message, ephemeral: true }).catch(() => {});
    else await interaction.reply({ content: message, ephemeral: true }).catch(() => {});
  }
});
client.login(process.env.DISCORD_TOKEN);
