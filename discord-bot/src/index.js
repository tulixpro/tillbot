require("dotenv").config();
const { Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require("discord.js");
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
const client = new Client({ intents: [GatewayIntentBits.Guilds] });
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
    .addStringOption(o => o.setName("nachricht").setDescription("Ankündigungstext").setRequired(true).setMaxLength(1500))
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
    const response = await fetch(base + "/api/maintenance", { signal: AbortSignal.timeout(8000) });
    const data = await response.json();
    await interaction.editReply(response.ok
      ? (data.enabled ? "🟠 TILLBOT meldet Wartungsmodus: " + (data.message || "Wartungsarbeiten") : "🟢 TILLBOT meldet: kein Wartungsmodus aktiv.")
      : "🟠 Status konnte nicht gelesen werden (HTTP " + response.status + ").");
  } catch { await interaction.editReply("🔴 TILLBOT-Backend ist momentan nicht erreichbar."); }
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
    if (interaction.commandName === "help") return interaction.reply({ content: "**TILLBOT-Befehle**\n/ask – KI ausprobieren\n/model – Modell wählen\n/report – Fehler melden und privates Ticket öffnen\n/status – Wartungsstatus prüfen\n/announce – Admin-Ankündigung senden", ephemeral: true });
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
