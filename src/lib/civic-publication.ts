import { duringTerm, type Entry } from "@/lib/civic-feed";
import leaders from "@/lib/live/civic-leaders.json";

// Use the same byline in the activity feed and the person's profile. A
// mention, a joint session or a link to an unrelated video is not authorship.
export function publication(item:Entry) {
  const owner=leaders.find(p=>p.role===item.role);
  if (!owner || !duringTerm(owner.role,item.date) || item.meeting) return;
  const blog=owner.channels.find(c=>c.label==="블로그")?.url;
  if (blog && item.url.startsWith(blog+"/") && /^[1-9]\d{0,14}$/.test(item.url.slice(blog.length+1))) {
    return {owner,channel:"블로그"};
  }
  // The feed checks the channel id and records the publisher of each video.
  if (owner.role==="국회의원" && item.source===owner.name+" 의원 공식 유튜브" &&
      /^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/.test(item.url)) {
    return {owner,channel:"유튜브"};
  }
}
