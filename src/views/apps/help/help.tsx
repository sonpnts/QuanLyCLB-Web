'use client'

import Card from '@mui/material/Card'
import CardHeader from '@mui/material/CardHeader'
import CardContent from '@mui/material/CardContent'
import Box from '@mui/material/Box'

import { isAdmin } from '@/utils/constants'
import { useAuth } from '@/contexts/authContext'

const GuideView = () => {
  const { auth } = useAuth()

  const admin = isAdmin(auth?.roles)

  return (
    <Card>
      <CardHeader title='Hướng dẫn sử dụng CMIS' className='p-4 sm:p-6' />

      <CardContent className='p-0'>
        <Box
          sx={{
            width: '100%',
            height: {
              xs: 'calc(100vh - 180px)',
              sm: 'calc(100vh - 200px)'
            },
            minHeight: 500,
            overflow: 'hidden'
          }}
        >
          <>
            { admin ? (
              <iframe
                src='https://docs.google.com/document/d/e/2PACX-1vT0TZPlAVTegD2CI-Cz0PDSJaL7kGvo2cbpTFpY-KcpupdxNwI4XGZf1h3qUZgF08K95hijRGUR6WTU/pub?embedded=true'
                title='Hướng dẫn sử dụng CMIS - Admin'
                width='100%'
                height='100%'
                style={{
                  border: 'none',
                  display: 'block'
                }}
                loading='lazy'
                allowFullScreen
              />
            ) : (
              <iframe
                src='https://docs.google.com/document/d/e/2PACX-1vRKE3oWFJlMtZbwjhA-MUp_9k2FI1oRmizHoMnjYVTGpCUz-JPnpdf8S2-Qxvow0p1Q_0tMEC9Dp8jC/pub?embedded=true'
                title='Hướng dẫn sử dụng CMIS - HLV'
                width='100%'
                height='100%'
                style={{
                  border: 'none',
                  display: 'block'
                }}
                loading='lazy'
                allowFullScreen
              />
            )}
          </>
        </Box>
      </CardContent>
    </Card>
  )
}

export default GuideView
