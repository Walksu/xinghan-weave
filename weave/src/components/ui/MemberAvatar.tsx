import type { Member } from "../../types/weave";

interface MemberAvatarProps {
  member: Member;
  size?: "xs" | "sm" | "md";
  bordered?: boolean;
  className?: string;
}

const SIZE_CLASSES = {
  xs: "w-[18px] h-[18px] text-[10px]",
  sm: "w-5 h-5 text-[10.5px]",
  md: "w-6 h-6 text-[11px]",
};

export function MemberAvatar({
  member,
  size = "sm",
  bordered = false,
  className = "",
}: MemberAvatarProps) {
  return (
    <span
      title={`${member.name} · ${member.role}`}
      style={{
        backgroundColor: member.avatarBg,
        color: member.avatarText,
      }}
      className={`inline-flex items-center justify-center rounded-full font-medium shrink-0 select-none ${
        SIZE_CLASSES[size]
      } ${bordered ? "ring-2 ring-white" : ""} ${className}`}
    >
      {member.shortName}
    </span>
  );
}

interface AvatarStackProps {
  members: Member[];
  size?: "xs" | "sm" | "md";
  max?: number;
}

export function AvatarStack({ members, size = "sm", max = 4 }: AvatarStackProps) {
  const shown = members.slice(0, max);
  const extra = members.length - shown.length;

  return (
    <div className="inline-flex items-center -space-x-1.5">
      {shown.map((m) => (
        <MemberAvatar key={m.id} member={m} size={size} bordered />
      ))}
      {extra > 0 && (
        <span
          className={`inline-flex items-center justify-center rounded-full bg-[#ECECE9] text-[#686864] font-medium ring-2 ring-white ${SIZE_CLASSES[size]}`}
        >
          +{extra}
        </span>
      )}
    </div>
  );
}
