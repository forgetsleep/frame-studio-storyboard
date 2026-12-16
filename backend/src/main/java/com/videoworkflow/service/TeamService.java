package com.videoworkflow.service;

import com.videoworkflow.dto.WorkspaceDtos.*;
import com.videoworkflow.entity.*;
import com.videoworkflow.repository.*;
import java.security.*;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
@Transactional(isolation = Isolation.READ_COMMITTED)
public class TeamService {
  private final FrameInbox inbox;
  private final FrameProjectPolicy policy;
  private final FrameWorkspaceRepository spaces;
  private final WorkspaceMembers members;
  private final WorkspaceInvitations invitations;
  private final SpaceAccess access;
  private final AuthService auth;
  private final InvitationDeliveryService delivery;
  private final SecureRandom random = new SecureRandom();

  TeamService(FrameInbox inbox, FrameProjectPolicy policy, FrameWorkspaceRepository spaces, WorkspaceMembers members,
      WorkspaceInvitations invitations, SpaceAccess access, AuthService auth, InvitationDeliveryService delivery) {
    this.policy = policy;
    this.delivery = delivery;
    this.spaces = spaces;
    this.members = members;
    this.invitations = invitations;
    this.inbox = inbox;
    this.access = access;
    this.auth = auth;
  }

  private Space view(FrameWorkspace space, String role) {
    return new Space(space.id, space.name == null ? space.proprietor().displayName + " 的工作空间" : space.name,
        space.team() ? "TEAM" : "PERSONAL", role, space.avatar, space.description, space.proprietor().id, space.revision);
  }

  public List<Space> list() {
    var actor = auth.current();
    var result = new ArrayList<Space>();
    result.add(view(spaces.findByOwnerId(actor.id), "OWNER"));
    for (var row : members.findByAccountIdOrderByCreatedAt(actor.id))
      result.add(view(row.workspace, row.permission));
    return result;
  }

  public Space get(String id) {
    var space = access.require(id);
    return view(space, access.role(space));
  }

  public Space save(String id, Profile input) {
    var space = id == null ? new FrameWorkspace() : access.require(id);
    if (id == null) space.teamOwner = auth.current();
    else permit("OWNER".equals(access.role(space)));
    space.name = input.name().strip();
    space.description = input.description();
    space.avatar = input.avatar();
    if (id == null) {
      space = spaces.save(space);
      join(space, auth.current(), "OWNER", "项目经理");
    }
    return view(space, "OWNER");
  }

  private void join(FrameWorkspace space, Account actor, String role, String job) {
    var row = new WorkspaceMember();
    row.workspace = space;
    row.account = actor;
    row.permission = role;
    row.job = job;
    members.save(row);
  }

  private Person person(Account actor, String role, String job, LocalDateTime time) {
    return new Person(actor.id, actor.displayName, actor.email, role, job, time, actor.avatar);
  }

  public List<Person> roster(String id) {
    var space = access.require(id);
    if (!space.team()) return List.of(person(space.owner, "OWNER", "", space.createdAt));
    return members.findByWorkspaceOrderByCreatedAt(space).stream()
        .map(m -> person(m.account, m.permission, m.job, m.createdAt)).toList();
  }

  private void permit(boolean allowed) {
    if (!allowed) throw new ResponseStatusException(FORBIDDEN, "没有此操作权限");
  }

  private void manage(FrameWorkspace space, String target) {
    var role = access.role(space);
    permit(space.team() && !"OWNER".equals(target) &&
        ("OWNER".equals(role) || ("ADMIN".equals(role) && "MEMBER".equals(target))));
  }

  public Map<String,Boolean> change(String id, String userId, Assignment input) {
    var space = access.require(id);
    var row = access.member(space, userId == null ? auth.current().id : userId);
    permit(row != null && !"OWNER".equals(row.permission));
    if (userId != null) manage(space, row.permission);
    if (input == null) {
      policy.removeMember(space, row.account.id);
      inbox.leave(row.id);
      members.delete(row);
    }
    else {
      manage(space, input.role());
      row.permission = input.role();
      row.job = input.job();
    }
    return Map.of("ok", true);
  }

  private boolean live(WorkspaceInvitation row) {
    return "PENDING".equals(row.status) && row.expiresAt.isAfter(LocalDateTime.now());
  }

  private Ticket ticket(WorkspaceInvitation row, String token) {
    return new Ticket(row.id, row.workspace.id, row.workspace.name, row.email,
        row.permission, row.job, row.expiresAt, token, sender(row), row.workspace.avatar, row.createdAt);
  }

  private String sender(WorkspaceInvitation row) {
    return row.inviter == null ? "团队管理员" : row.inviter.displayName;
  }

  private boolean valid(WorkspaceInvitation row, Proof proof) {
    return row != null && row.digest != null && proof.token() != null && proof.token().length() == 64 &&
        MessageDigest.isEqual(digest(proof.token()).getBytes(StandardCharsets.US_ASCII),
            row.digest.getBytes(StandardCharsets.US_ASCII)) && row.workspace.team();
  }

  public Preview preview(String id, Proof proof, boolean signedIn) {
    var row = invitations.findById(id).orElse(null);
    if (!valid(row, proof)) throw new ResponseStatusException(NOT_FOUND, "邀请链接无效");
    var actor = signedIn ? auth.current() : null;
    boolean member = actor != null && access.member(row.workspace, actor.id) != null;
    boolean self = actor != null && row.inviter != null && row.inviter.id.equals(actor.id);
    String identity = actor == null ? "GUEST" : self ? "SENDER" : member ? "MEMBER" :
        actor.email == null ? "MISSING" : row.email.equalsIgnoreCase(actor.email) ? "MATCH" : "OTHER";
    String status = "PENDING".equals(row.status) && !live(row) ? "EXPIRED" : row.status;
    String masked = row.email.substring(0,1) + "***" + row.email.substring(row.email.lastIndexOf('@'));
    return new Preview(row.workspace.name, row.workspace.avatar, sender(row),
        self && member ? row.email : masked, row.permission, row.job, row.createdAt, row.expiresAt,
        status, identity, member ? row.workspace.id : null,
        actor == null ? null : actor.email, actor == null ? null : actor.avatar);
  }

  private String digest(String value) {
    try {
      var bytes = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
      return HexFormat.of().formatHex(bytes);
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  private Ticket issue(WorkspaceInvitation row) {
    byte[] bytes = new byte[32];
    random.nextBytes(bytes);
    String token = HexFormat.of().formatHex(bytes);
    row.digest = digest(token);
    row.expiresAt = LocalDateTime.now().plusDays(7);
    invitations.save(row);
    return delivery.deliver(ticket(row, token));
  }

  public Ticket invite(String id, Invite input) {
    var space = access.require(id);
    manage(space, input.assignment().role());
    String email = input.email().strip().toLowerCase(Locale.ROOT);
    if (members.findByWorkspaceOrderByCreatedAt(space).stream().anyMatch(m -> email.equals(m.account.email)))
      throw new ResponseStatusException(CONFLICT, "对方已加入团队");
    if (pending(id).stream().anyMatch(i -> email.equals(i.email())))
      throw new ResponseStatusException(CONFLICT, "已有待接受邀请，请在「待接受邀请」查看详情或重新生成链接");
    var row = new WorkspaceInvitation();
    row.workspace = space;
    row.inviter = auth.current();
    row.email = email;
    row.permission = input.assignment().role();
    row.job = input.assignment().job();
    return issue(row);
  }

  public List<Ticket> pending(String id) {
    var space = access.require(id);
    manage(space, "MEMBER");
    return invitations.findByWorkspaceAndStatus(space, "PENDING").stream()
        .filter(this::live).map(row -> ticket(row, null)).toList();
  }

  public List<Ticket> inbox() {
    String email = auth.current().email;
    if (email == null) return List.of();
    return invitations.findByEmailAndStatus(email, "PENDING").stream()
        .filter(this::live).map(row -> ticket(row, null)).toList();
  }

  private WorkspaceInvitation active(String id, String spaceId) {
    var row = invitations.findLockedById(id);
    if (row == null || !row.workspace.id.equals(spaceId) || !live(row))
      throw new ResponseStatusException(GONE, "邀请已过期、已处理或已撤销");
    return row;
  }

  public Ticket revise(String spaceId, String id, boolean renew) {
    var space = access.require(spaceId);
    var row = active(id, spaceId);
    manage(space, row.permission);
    if (renew) {
      row.inviter = auth.current();
      return issue(row);
    }
    row.status = "REVOKED";
    // Retain only the digest for read-only status checks. active() rejects reuse.
    return ticket(row, null);
  }

  public Ticket respond(String id, Proof proof, boolean accept) {
    String spaceId = invitations.spaceId(id);
    var space = spaceId == null ? null : spaces.lockSpace(spaceId);
    var row = space == null ? null : invitations.findLockedById(id);
    var actor = auth.current();
    if (!valid(row, proof) || (row.inviter != null && row.inviter.id.equals(actor.id)))
      throw new ResponseStatusException(FORBIDDEN, "请打开邀请人提供的最新专属链接");
    if (!live(row))
      throw new ResponseStatusException(GONE, "邀请已过期、已处理或已撤销");
    String email = actor.email == null ? proof.email() : actor.email;
    if (!row.email.equalsIgnoreCase(email))
      throw new ResponseStatusException(FORBIDDEN, "请使用受邀邮箱对应的账号");
    // Profile email remains unverified. Every invitation requires its own proof.
    actor.email = row.email;
    if (accept) {
      if (access.member(space, actor.id) != null)
        throw new ResponseStatusException(CONFLICT, "已经加入团队");
      join(space, actor, row.permission, row.job);
    }
    row.status = accept ? "ACCEPTED" : "REJECTED";
    // Retain only the digest for read-only status checks. active() rejects reuse.
    return ticket(row, null);
  }
}
