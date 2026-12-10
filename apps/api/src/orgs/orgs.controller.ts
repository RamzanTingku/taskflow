import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { createOrgSchema, inviteSchema, updateMemberSchema, type OrgRole } from "@taskflow/shared";
import { z } from "zod";
import { AccessService } from "../common/access.service";
import { CurrentUser, NoDemo, Public, type AuthUser } from "../common/auth.guard";
import { ZodPipe } from "../common/zod.pipe";
import { OrgsService } from "./orgs.service";

@ApiTags("organisations")
@ApiBearerAuth()
@Controller()
export class OrgsController {
  constructor(private readonly orgs: OrgsService, private readonly access: AccessService) {}

  @Get("orgs")
  list(@CurrentUser() u: AuthUser) {
    return this.orgs.list(u.id);
  }

  @Post("orgs")
  create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(createOrgSchema)) b: z.infer<typeof createOrgSchema>) {
    return this.orgs.createOrg(u.id, b.name);
  }

  @Get("orgs/:orgId/members")
  async members(@CurrentUser() u: AuthUser, @Param("orgId") orgId: string) {
    await this.access.requireOrg(u.id, orgId, "VIEWER");
    return this.orgs.members(orgId);
  }

  @Patch("orgs/:orgId/members/:userId")
  async setRole(
    @CurrentUser() u: AuthUser,
    @Param("orgId") orgId: string,
    @Param("userId") userId: string,
    @Body(new ZodPipe(updateMemberSchema)) b: { role: OrgRole },
  ) {
    const actor = await this.access.requireOrg(u.id, orgId, "ADMIN");
    return this.orgs.setRole(actor, orgId, userId, b.role);
  }

  @Delete("orgs/:orgId/members/:userId")
  @NoDemo()
  @HttpCode(204)
  async remove(@CurrentUser() u: AuthUser, @Param("orgId") orgId: string, @Param("userId") userId: string) {
    // Anyone may leave; removing others needs ADMIN.
    const actor = await this.access.requireOrg(u.id, orgId, userId === u.id ? "VIEWER" : "ADMIN");
    await this.orgs.remove(userId === u.id ? "OWNER" : actor, orgId, userId);
  }

  @Get("orgs/:orgId/invites")
  async invites(@CurrentUser() u: AuthUser, @Param("orgId") orgId: string) {
    await this.access.requireOrg(u.id, orgId, "ADMIN");
    return this.orgs.listInvites(orgId);
  }

  @Post("orgs/:orgId/invites")
  async invite(
    @CurrentUser() u: AuthUser,
    @Param("orgId") orgId: string,
    @Body(new ZodPipe(inviteSchema)) b: z.infer<typeof inviteSchema>,
  ) {
    const actor = await this.access.requireOrg(u.id, orgId, "ADMIN");
    return this.orgs.invite(u.id, actor, orgId, b.email, b.role);
  }

  @Delete("orgs/:orgId/invites/:inviteId")
  @HttpCode(204)
  async revoke(@CurrentUser() u: AuthUser, @Param("orgId") orgId: string, @Param("inviteId") inviteId: string) {
    await this.access.requireOrg(u.id, orgId, "ADMIN");
    await this.orgs.revokeInvite(orgId, inviteId);
  }

  @Public()
  @Get("invites/:token")
  preview(@Param("token") token: string) {
    return this.orgs.previewInvite(token);
  }

  @Post("invites/:token/accept")
  @HttpCode(200)
  accept(@CurrentUser() u: AuthUser, @Param("token") token: string) {
    return this.orgs.acceptInvite(u.id, u.email, token);
  }
}
