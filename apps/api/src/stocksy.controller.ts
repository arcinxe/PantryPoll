import { BadRequestException, Body, Controller, Delete, Get, Headers, Param, ParseUUIDPipe, Patch, Post, Put, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { AdminGuard, adminCookieName } from './auth/admin.guard';
import { StocksyService } from './stocksy.service';

type AuthRequest = Request & { adminUserId?: string };
const guestCookieName = 'stocksy_guest';

@Controller()
export class StocksyController {
  constructor(private readonly service: StocksyService) {}

  @Post('admin/auth/login')
  async login(@Body() body: Record<string, unknown>, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    assertOrigin(request);
    const result = await this.service.login(body.username, body.password);
    response.cookie(adminCookieName, result.token, cookieOptions(Number(process.env.ADMIN_SESSION_TTL_DAYS ?? 14)));
    return { expiresAt: result.expiresAt };
  }

  @UseGuards(AdminGuard)
  @Post('admin/auth/logout')
  async logout(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    assertOrigin(request); await this.service.logout(request.cookies?.[adminCookieName]);
    response.clearCookie(adminCookieName, cookieOptions(0)); return { ok: true };
  }

  @UseGuards(AdminGuard)
  @Get('admin/auth/me')
  async currentAdmin(@Req() request: AuthRequest) { return this.service.currentAdmin(request.adminUserId!); }

  @UseGuards(AdminGuard)
  @Get('admin/guests')
  listGuestIdentities() { return this.service.listGuestIdentities(); }

  @UseGuards(AdminGuard)
  @Get('admin/guests/:identityId')
  guestIdentityDetail(@Param('identityId',ParseUUIDPipe) identityId:string) { return this.service.guestIdentityDetail(identityId); }

  @UseGuards(AdminGuard)
  @Post('admin/guests/:identityId/block')
  blockGuest(@Param('identityId',ParseUUIDPipe) identityId:string,@Req() request:Request) { assertOrigin(request); return this.service.setGuestBlocked(identityId,true); }

  @UseGuards(AdminGuard)
  @Delete('admin/guests/:identityId/block')
  unblockGuest(@Param('identityId',ParseUUIDPipe) identityId:string,@Req() request:Request) { assertOrigin(request); return this.service.setGuestBlocked(identityId,false); }

  @UseGuards(AdminGuard)
  @Get('admin/templates')
  listTemplates() { return this.service.listTemplates(); }

  @UseGuards(AdminGuard)
  @Post('admin/templates')
  createTemplate(@Body() body: Record<string, any>, @Req() request: Request) { assertOrigin(request); return this.service.createTemplate(body); }

  @UseGuards(AdminGuard)
  @Patch('admin/templates/:id')
  updateTemplate(@Param('id',ParseUUIDPipe) id:string,@Body() body:Record<string,any>,@Req() request:Request) { assertOrigin(request); return this.service.updateTemplate(id,body); }

  @UseGuards(AdminGuard)
  @Post('admin/templates/:id/archive')
  archiveTemplate(@Param('id',ParseUUIDPipe) id:string,@Req() request:Request) { assertOrigin(request); return this.service.archiveTemplate(id); }

  @UseGuards(AdminGuard)
  @Post('admin/templates/:id/fields')
  createField(@Param('id',ParseUUIDPipe) id:string,@Body() body:Record<string,any>,@Req() request:Request) { assertOrigin(request); return this.service.createField(id,body); }

  @UseGuards(AdminGuard)
  @Patch('admin/templates/:id/fields/:fieldId')
  updateField(@Param('id',ParseUUIDPipe) id:string,@Param('fieldId',ParseUUIDPipe) fieldId:string,@Body() body:Record<string,any>,@Req() request:Request) { assertOrigin(request); return this.service.updateField(id,fieldId,body); }

  @UseGuards(AdminGuard)
  @Post('admin/templates/:id/fields/:fieldId/archive')
  archiveField(@Param('id',ParseUUIDPipe) id:string,@Param('fieldId',ParseUUIDPipe) fieldId:string,@Req() request:Request) { assertOrigin(request); return this.service.archiveField(id,fieldId); }

  @UseGuards(AdminGuard)
  @Get('admin/inventories')
  listInventories() { return this.service.listInventories(); }

  @UseGuards(AdminGuard)
  @Post('admin/inventories')
  createInventory(@Body() body:Record<string,any>,@Req() request:Request) { assertOrigin(request); return this.service.createInventory(body); }

  @UseGuards(AdminGuard)
  @Put('admin/inventories/order')
  reorderInventories(@Body() body:Record<string,any>,@Req() request:Request) { assertOrigin(request); return this.service.reorderInventories(body.inventoryIds); }

  @UseGuards(AdminGuard)
  @Get('admin/inventories/:id')
  inventoryDetail(@Param('id',ParseUUIDPipe) id:string) { return this.service.inventoryDetail(id); }

  @UseGuards(AdminGuard)
  @Patch('admin/inventories/:id')
  updateInventory(@Param('id',ParseUUIDPipe) id:string,@Body() body:Record<string,any>,@Req() request:Request) { assertOrigin(request); return this.service.updateInventory(id,body); }

  @UseGuards(AdminGuard)
  @Post('admin/inventories/:id/items')
  createItem(@Param('id',ParseUUIDPipe) id:string,@Body() body:Record<string,any>,@Req() request:Request) { assertOrigin(request); return this.service.createItem(id,body); }

  @UseGuards(AdminGuard)
  @Patch('admin/inventories/:id/items/:itemId')
  updateItem(@Param('id',ParseUUIDPipe) id:string,@Param('itemId',ParseUUIDPipe) itemId:string,@Body() body:Record<string,any>,@Req() request:Request) { assertOrigin(request); return this.service.updateItem(id,itemId,body); }

  @UseGuards(AdminGuard)
  @Put('admin/inventories/:id/items/order')
  reorderItems(@Param('id',ParseUUIDPipe) id:string,@Body() body:Record<string,any>,@Req() request:Request) { assertOrigin(request); return this.service.reorderItems(id,body.itemIds); }

  @UseGuards(AdminGuard)
  @Post('admin/inventories/:id/items/:itemId/photo')
  @UseInterceptors(FileInterceptor('photo',{limits:{fileSize:Number(process.env.MAX_PHOTO_BYTES??5*1024*1024)}}))
  uploadPhoto(@Param('id',ParseUUIDPipe) id:string,@Param('itemId',ParseUUIDPipe) itemId:string,@UploadedFile() file:Express.Multer.File,@Req() request:Request) { assertOrigin(request); if(!file?.buffer) throw new BadRequestException('Choose a photo.'); return this.service.savePhoto(id,itemId,file.buffer); }

  @UseGuards(AdminGuard)
  @Delete('admin/inventories/:id/items/:itemId/photo')
  removePhoto(@Param('id',ParseUUIDPipe) id:string,@Param('itemId',ParseUUIDPipe) itemId:string,@Req() request:Request) { assertOrigin(request); return this.service.removePhoto(id,itemId); }

  @UseGuards(AdminGuard)
  @Get('admin/inventories/:id/items/:itemId/photo')
  async adminPhoto(@Param('itemId',ParseUUIDPipe) itemId:string,@Res() response:Response) { const image=await this.service.readPhoto(itemId); response.setHeader('Content-Type',image.type); response.setHeader('Cache-Control','private, no-store'); response.send(image.buffer); }

  @UseGuards(AdminGuard)
  @Get('admin/invitations')
  listInvitations() { return this.service.listInvitations(); }

  @UseGuards(AdminGuard)
  @Post('admin/invitations')
  createInvitation(@Body() body:Record<string,any>,@Req() request:Request) { assertOrigin(request); return this.service.createInvitation(body); }

  @UseGuards(AdminGuard)
  @Get('admin/invitations/:id')
  invitationDetail(@Param('id',ParseUUIDPipe) id:string) { return this.service.invitationDetail(id); }

  @UseGuards(AdminGuard)
  @Post('admin/invitations/:id/revoke')
  revokeInvitation(@Param('id',ParseUUIDPipe) id:string,@Req() request:Request) { assertOrigin(request); return this.service.revokeInvitation(id); }

  @UseGuards(AdminGuard)
  @Delete('admin/invitations/:id/inventories/:inventoryId/responses')
  clearInventoryResponses(@Param('id',ParseUUIDPipe) id:string,@Param('inventoryId',ParseUUIDPipe) inventoryId:string,@Req() request:Request) { assertOrigin(request); return this.service.clearInventoryResponses(id,inventoryId); }

  @UseGuards(AdminGuard)
  @Delete('admin/invitations/:id')
  deleteInvitation(@Param('id',ParseUUIDPipe) id:string,@Body() body:Record<string,unknown>,@Req() request:Request) { assertOrigin(request); if(body.confirmed!==true) throw new BadRequestException('Confirm deletion to remove this invitation and its responses.'); return this.service.deleteInvitation(id); }

  @UseGuards(AdminGuard)
  @Get('admin/invitations/:id/results')
  invitationResults(@Param('id',ParseUUIDPipe) id:string) { return this.service.invitationResults(id); }

  @Post('guest/:token/join')
  async join(@Param('token') token:string,@Body() body:Record<string,unknown>,@Req() request:Request,@Res({passthrough:true}) response:Response) {
    assertOrigin(request); const result=await this.service.joinInvitation(token,body.nickname,request.cookies?.[guestCookieName]);
    response.cookie(guestCookieName,result.token,cookieOptions(Number(process.env.GUEST_COOKIE_TTL_DAYS??365)));
    const {token:_token,...publicResult}=result; return publicResult;
  }

  @Get('guest/:token/identity')
  identityHint(@Param('token') token:string,@Req() request:Request) { return this.service.guestIdentityHint(token,request.cookies?.[guestCookieName]); }

  @Get('guest/:token/catalogue')
  catalogue(@Param('token') token:string,@Req() request:Request,@Headers('x-stocksy-filters') filters?:string) { return this.service.guestCatalogue(token,request.cookies?.[guestCookieName],filters); }

  @Patch('guest/:token/nickname')
  updateNickname(@Param('token') token:string,@Body() body:Record<string,unknown>,@Req() request:Request) { assertOrigin(request); return this.service.updateNickname(token,request.cookies?.[guestCookieName],body.nickname); }

  @Post('guest/:token/items/:itemId/selection')
  selectItem(@Param('token') token:string,@Param('itemId',ParseUUIDPipe) itemId:string,@Body() body:Record<string,unknown>,@Req() request:Request) { assertOrigin(request); if(typeof body.selected!=='boolean') throw new BadRequestException('Selected must be true or false.'); return this.service.selectItem(token,request.cookies?.[guestCookieName],itemId,body.selected); }

  @Post('guest/:token/items/:itemId/vote')
  setVote(@Param('token') token:string,@Param('itemId',ParseUUIDPipe) itemId:string,@Body() body:Record<string,unknown>,@Req() request:Request) { assertOrigin(request); return this.service.setVote(token,request.cookies?.[guestCookieName],itemId,body.value); }

  @Delete('guest/:token/items/:itemId/vote')
  removeVote(@Param('token') token:string,@Param('itemId',ParseUUIDPipe) itemId:string,@Req() request:Request) { assertOrigin(request); return this.service.removeVote(token,request.cookies?.[guestCookieName],itemId); }

  @Get('guest/:token/items/:itemId/photo')
  async guestPhoto(@Param('token') token:string,@Param('itemId',ParseUUIDPipe) itemId:string,@Req() request:Request,@Res() response:Response) {
    await this.service.photoAllowedForGuest(token,request.cookies?.[guestCookieName],itemId); const image=await this.service.readPhoto(itemId);
    response.setHeader('Content-Type',image.type); response.setHeader('Cache-Control','private, no-store'); response.send(image.buffer);
  }
}

function cookieOptions(days:number) {
  return { httpOnly:true, secure:process.env.NODE_ENV==='production', sameSite:'lax' as const, path:'/', maxAge:days*86400000 };
}
function assertOrigin(request:Request) {
  const expected=process.env.APP_ORIGIN;
  if(expected && request.headers.origin!==expected) throw new BadRequestException('Request origin is not allowed.');
}
